import { readFileSync } from 'node:fs';

// El HTML de descarga se sirve sin el bundle de React. Incluimos la misma paleta que usa la app.
const palette = readFileSync(new URL('../../web/src/flashreply.css', import.meta.url), 'utf8');

export const gateStyle = `
${palette}
:root{color-scheme:light dark}
*{box-sizing:border-box}
[hidden],form:not(.guided) .js{display:none!important}
body{margin:0;color:var(--ui-foreground);background:var(--ui-background);font:16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Arial,sans-serif;-webkit-font-smoothing:antialiased}
main{width:min(100% - 48px,1000px);margin:auto;padding-bottom:40px}
.brand{display:flex;align-items:center;gap:12px;min-height:78px;border-bottom:1px solid var(--ui-border);margin-bottom:clamp(24px,6vh,76px)}
.brand b{font-size:19px;letter-spacing:-.04em;line-height:1.15;overflow-wrap:anywhere}
.wave{display:flex;gap:3px;align-items:center;height:32px;color:var(--ui-primary)}
.wave i{width:4px;height:10px;background:currentColor;border-radius:4px}
.wave i:nth-child(even){height:21px}.wave i:nth-child(3){height:30px}
.type{color:var(--ui-muted-foreground);margin-left:auto;white-space:nowrap;font-size:11px;letter-spacing:.12em;font-weight:600;text-transform:uppercase}
.layout{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.1fr);gap:clamp(32px,6vw,80px);align-items:start}
.cover{position:relative;aspect-ratio:1;overflow:hidden;background:var(--ui-secondary);border-radius:18px}
.cover img{width:100%;height:100%;object-fit:cover;position:absolute;inset:0}
.vinyl{position:absolute;inset:5%;border-radius:50%;background:repeating-radial-gradient(circle,#191a1d 0px,#2e3035 1px,#141517 3px)}
.vinyl:after{content:"";position:absolute;inset:32%;border-radius:50%;background:radial-gradient(circle,var(--ui-background) 0 5%,var(--ui-primary) 6%)}
h1,h2,p{margin:0;overflow-wrap:anywhere}h1,h2{font-size:clamp(24px,2.3vw,32px);line-height:1.13;font-weight:700;letter-spacing:-.035em}
h1{margin-top:22px}.artist{margin-top:8px;color:var(--ui-muted-foreground);font-size:17px}
.player{width:100%;height:122px;border:0;border-radius:11px;display:block;margin-top:20px}
form{background:var(--ui-card);border:1px solid var(--ui-border);border-radius:22px;padding:clamp(22px,3vw,38px);min-width:0}
#progress{display:flex;flex-wrap:wrap;align-items:center;gap:12px;color:var(--ui-primary);margin-bottom:25px;font-size:13px;font-weight:650}
.bars{flex:1;display:flex;gap:5px}.bars i{flex:1;background:var(--ui-border);height:4px;border-radius:3px}.bars .active{background:var(--ui-primary)}
h2:focus{outline:0}
.lead{color:var(--ui-muted-foreground);font-size:15px;margin:10px 0 20px}
label,summary{font-size:14px;font-weight:550}
input:not([type=checkbox]){display:block;width:100%;color:var(--ui-foreground);background:var(--ui-background);border:1px solid var(--ui-input);border-radius:10px;margin:6px 0 12px;line-height:1.4;font-family:inherit;font-size:16px;padding:14px}
input::placeholder{color:var(--ui-muted-foreground);opacity:1}
details{margin:14px 0}summary{color:var(--ui-muted-foreground);cursor:pointer}details[open] summary{margin-bottom:12px}
.consent{display:flex;gap:10px;color:var(--ui-muted-foreground);font-size:13px;font-weight:400;line-height:1.45;cursor:pointer}
.consent input{margin:2px 0 0;flex:none;width:17px;height:17px;accent-color:var(--ui-primary)}
button,a{-webkit-tap-highlight-color:transparent;touch-action:manipulation}
button{cursor:pointer;border:0;font:inherit;font-weight:650}
.primary{display:flex;justify-content:center;align-items:center;gap:10px;width:100%;min-height:52px;border-radius:12px;color:var(--ui-primary-foreground);background:var(--ui-primary);margin-top:24px}
.primary:hover{background:var(--ui-sidebar-accent-foreground)}
.plain{color:var(--ui-muted-foreground);font-size:14px;min-height:44px;background:none;display:block;margin:6px auto -10px}
.plain:hover{color:var(--ui-foreground)}#back{margin:6px 0 -10px;padding:0 6px}
a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid var(--ui-ring);outline-offset:3px}
.actions{display:grid;gap:9px}
.actions a{display:flex;gap:11px;align-items:center;color:var(--ui-foreground);text-decoration:none;padding:13px;background:var(--ui-secondary);border:1px solid var(--ui-border);border-radius:12px;font-weight:550;font-size:15px;overflow-wrap:anywhere}
.actions a:hover{border-color:var(--ui-primary)}
.actions svg{color:var(--ui-primary);flex:none}
.actions small{margin-left:auto;font-size:12px;color:var(--ui-muted-foreground);font-weight:400;white-space:nowrap}
.actions a[data-opened]{background:var(--ui-sidebar-accent)}
.actions a[data-opened] small{color:var(--ui-sidebar-accent-foreground)}
.error{background:color-mix(in srgb,var(--ui-destructive) 9%,var(--ui-card));color:var(--ui-destructive);padding:12px;border-radius:10px;margin-bottom:14px;font-size:14px}
.note{color:var(--ui-muted-foreground);font-size:13px;margin-top:14px}
.track{background:var(--ui-secondary);padding:16px;border-radius:12px;display:flex;gap:14px;align-items:center;font-weight:600;font-size:15px;overflow-wrap:anywhere}
.track svg{flex:none;color:var(--ui-primary)}
.connect{display:grid;gap:12px;padding:14px;border:1px solid var(--ui-border);border-radius:14px;background:var(--ui-background)}
.connect .note{margin-top:-2px;text-align:center}
.todo{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fit,minmax(132px,1fr));gap:8px}
.todo li,.chip{display:flex;align-items:center;gap:8px;min-width:0;min-height:44px;padding:9px 12px;border-radius:10px;background:var(--ui-secondary);border:1px solid transparent;font-size:14px;font-weight:550}
.todo svg{color:var(--ui-primary);flex:none;width:18px;height:18px}
.todo span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.chip{cursor:pointer}.chip:has(input:checked){border-color:var(--ui-primary)}
.chip input{margin:0;flex:none;width:16px;height:16px;accent-color:var(--ui-primary)}
.todo .ok{background:var(--ui-sidebar-accent)}.todo .ok:after{content:"✓";color:var(--ui-sidebar-accent-foreground);font-weight:700}
.todo .no{color:var(--ui-muted-foreground)}.todo .no svg{color:currentColor}.todo .no:after{content:"✕";font-size:12px}
.connect label:not(.chip){font-size:14px}.muted{color:var(--ui-muted-foreground);font-weight:400}
textarea{display:block;width:100%;min-height:64px;resize:vertical;color:var(--ui-foreground);background:var(--ui-card);border:1px solid var(--ui-input);border-radius:10px;margin:6px 0 0;font-size:16px;line-height:1.4;font-family:inherit;padding:10px 12px}
textarea:focus-visible{outline:2px solid var(--ui-ring);outline-offset:3px}
.connect .primary,.connect .secondary{margin-top:0}
.secondary{display:flex;justify-content:center;align-items:center;gap:10px;width:100%;min-height:48px;border-radius:12px;color:var(--ui-foreground);background:none;border:1px solid var(--ui-border)}
.secondary:hover{border-color:var(--ui-primary)}
.or{color:var(--ui-muted-foreground);font-size:13px;margin:18px 0 9px}
.done{display:grid;gap:2px;background:var(--ui-sidebar-accent);color:var(--ui-foreground);padding:12px 14px;border-radius:10px;margin-bottom:18px;font-size:14px}
.done b{color:var(--ui-sidebar-accent-foreground)}
form:not(.guided) section+section{margin-top:24px;border-top:1px solid var(--ui-border);padding-top:24px}
@media(max-width:760px){
 main{width:min(100% - 32px,500px);padding-bottom:24px}.layout{display:block}.brand{min-height:58px;margin-bottom:20px}.brand b{font-size:17px}.type{font-size:10px}
 .info{display:grid;grid-template-columns:92px minmax(0,1fr);align-items:center;gap:15px}.cover{border-radius:12px}
 h1{margin:0;font-size:20px}.artist{font-size:14px;margin-top:6px}.player{margin-top:16px;height:115px}
 form{margin-top:20px;padding:20px;border-radius:17px}#progress{margin-bottom:19px}.lead{margin:8px 0 15px}.primary{margin-top:20px}
}
@media(max-width:370px){.info{grid-template-columns:74px minmax(0,1fr);gap:12px}h1{font-size:18px}form{padding:16px}.type{letter-spacing:.04em}}
`;

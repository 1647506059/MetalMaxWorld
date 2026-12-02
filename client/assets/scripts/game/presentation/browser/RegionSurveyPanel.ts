import type { MapDefinition } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import type { FieldMarker } from '../shared/FieldGuide';
import { buildRegionSurvey, paintRegionSurvey, surveyCanvas, surveyPageSize, surveyRoles, surveyWindow } from '../shared/RegionSurvey';

const sheet = `
.mm-survey {color:#efe9d7;font:15px/1.5 system-ui,sans-serif;min-width:0}
.mm-survey-grid {display:grid;grid-template-columns:minmax(0,1.65fr) minmax(200px,1fr);gap:16px}
.mm-survey figure {margin:0;min-width:0}
.mm-survey canvas {display:block;width:100%;height:auto;image-rendering:pixelated;background:#101e20;border:1px solid #52675b;box-sizing:border-box}
.mm-survey figcaption,.mm-survey nav,.mm-survey-key {display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.mm-survey figcaption,.mm-survey-heading {color:#e8cd91;font-weight:600;padding-bottom:6px}
.mm-survey figcaption {justify-content:space-between}
.mm-survey-positions {white-space:pre-line;font-variant-numeric:tabular-nums;border-bottom:1px solid #465a51;padding-bottom:7px;margin-bottom:7px}
.mm-survey-list {display:grid;gap:3px}
.mm-survey button {background:#253831;color:#eee7d2;border:1px solid #496055;font:inherit;line-height:1.25;padding:6px 9px;cursor:pointer;border-radius:3px;min-height:32px}
.mm-survey button:focus-visible,.mm-survey button:hover:not(:disabled),.mm-survey button[aria-pressed=true] {outline:1px solid #f1cd83;background:#34483b;color:#fff2ce}
.mm-survey button:disabled {opacity:.5;cursor:default}
.mm-survey nav {margin-top:7px}
.mm-survey nav span {font-variant-numeric:tabular-nums;color:#ccd7ca}
.mm-survey-list button {display:flex;align-items:center;gap:6px;text-align:left}
.mm-survey-list button span:last-child {white-space:nowrap;color:#cad8c9;margin-left:auto;font-size:.88em}
.mm-survey i {display:inline-block;width:9px;height:9px;flex:0 0 9px}
.mm-survey-key {font-size:.9em;color:#cad5c8;margin-top:8px}
.mm-survey-key span {display:inline-flex;gap:5px;align-items:center}
@media(max-width:680px) {.mm-survey-grid{grid-template-columns:1fr;gap:8px}.mm-survey-list{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}.mm-survey button{min-height:38px}}
`;
export function renderRegionSurvey(host:HTMLElement, map:MapDefinition, snapshot:ReadonlyData<Snapshot>, view:MapView):void {
    const survey=buildRegionSurvey(map,snapshot,view);
    const el=<K extends keyof HTMLElementTagNameMap>(tag:K, cls='', text='')=>{
        const n=document.createElement(tag); if (cls) n.className=cls; if (text) n.textContent=text; return n;
    };
    const button=(label:string, click:()=>void)=>{
        const b=el('button','',label); b.type='button'; b.onclick=click; return b;
    };
    const root=el('section','mm-survey'), css=el('style','',sheet), grid=el('div','mm-survey-grid');
    const figure=el('figure'), caption=el('figcaption'), scope=el('span'), north=el('span','','↑ 北');
    const canvas=el('canvas'); canvas.width=surveyCanvas.width; canvas.height=surveyCanvas.height;
    canvas.setAttribute('role','img'); canvas.setAttribute('aria-label',map.title+'地图，地点和坐标列于地标目录');
    const ctx=canvas.getContext('2d');
    const side=el('div'), positions=el('div','mm-survey-positions',survey.positionText);
    const list=el('div','mm-survey-list'), nav=el('nav'), index=el('span'), modes=el('nav'), key=el('div','mm-survey-key');
    const player=survey.markers.find(m=>m.role==='player'), vehicle=survey.markers.find(m=>m.role==='vehicle');
    let selected:FieldMarker|undefined, page=0;
    const pages=Math.max(1,Math.ceil(survey.sites.length/surveyPageSize));
    function draw() {
        const window=surveyWindow(survey,selected);
        scope.textContent= selected ? selected.name+'　('+selected.x+', '+selected.y+')' : '全图　'+survey.bounds.width+' × '+survey.bounds.height;
        if (ctx) paintRegionSurvey(survey,window,selected,(color,x,y,w,h)=>{ ctx.fillStyle=color; ctx.fillRect(x,y,w,h); });
    }
    function locate(m?:FieldMarker) { selected=m; draw(); sync(); }
    const overview=button('全图',()=>locate()), self=button('定位自己',()=>locate(player)), tank=button('定位战车',()=>locate(vehicle));
    const prev=button('上一页',()=>{ if (page>0) {page--; sync();} }), next=button('下一页',()=>{ if (page+1<pages) {page++; sync();} });
    function sync() {
        prev.disabled=page===0; next.disabled=page===pages-1; index.textContent=(page+1)+' / '+pages;
        overview.setAttribute('aria-pressed',String(!selected)); self.setAttribute('aria-pressed',String(!!player&&selected===player));
        tank.setAttribute('aria-pressed',String(!!vehicle&&selected===vehicle));
        const entries=survey.sites.slice(page*surveyPageSize,(page+1)*surveyPageSize);
        list.replaceChildren(...entries.map((m,i)=>{
            const b=button('',()=>{
                locate(m);
                (list.children[i] as HTMLButtonElement)?.focus?.();
            }), dot=el('i');
            dot.style.backgroundColor=m.color;
            b.setAttribute('aria-pressed',String(selected===m)); b.title=surveyRoles[m.role]+' · '+m.name;
            b.append(dot,el('span','',(i+1)+' '+m.name),el('span','','('+m.x+', '+m.y+')')); return b;
        }));
        if (!entries.length) list.textContent='暂无可见地标';
    }
    for (const terrain of [...survey.key,{name:'出口',color:'#90ead0'},{name:'强敌',color:'#ff826e'}]) {
        const item=el('span'), swatch=el('i'); swatch.style.backgroundColor=terrain.color; item.append(swatch,el('span','',terrain.name)); key.append(item);
    }
    caption.append(scope,north); modes.append(overview);
    if (player) modes.append(self); if (vehicle) modes.append(tank);
    figure.append(caption,canvas,modes,key); nav.append(prev,index,next);
    side.append(positions,el('div','mm-survey-heading','地标目录 · 由近及远'),list); if (pages>1) side.append(nav);
    grid.append(figure,side); root.append(grid); host.replaceChildren(css,root); draw(); sync();
    const focusFirst=()=>((list.children[0] as HTMLButtonElement) || overview).focus?.();
    root.onkeydown=event=>{
        if (event.altKey || event.ctrlKey || event.metaKey) return;
        const k=event.key.toLowerCase(), controls=Array.from(list.children) as HTMLButtonElement[];
        controls.push(overview); if (player) controls.push(self); if (vehicle) controls.push(tank);
        const i=controls.indexOf(document.activeElement as HTMLButtonElement);
        if (!['arrowleft','arrowright','arrowup','arrowdown','w','a','s','d','e'].includes(k) && !/^[1-5]$/.test(k)) return;
        event.preventDefault(); event.stopPropagation(); if (event.repeat) return;
        if (['arrowleft','a','arrowright','d'].includes(k)) {
            const step=['arrowleft','a'].includes(k) ? -1 : 1;
            page=Math.max(0,Math.min(pages-1,page+step)); sync(); focusFirst();
        } else if (['arrowup','w','arrowdown','s'].includes(k)) {
            const step=['arrowup','w'].includes(k) ? -1 : 1;
            controls[(i+step+controls.length)%controls.length].focus();
        } else if (k==='e') (controls[i] || controls[0]).click();
        else controls[Number(k)-1]?.click();
    };
    focusFirst();
}

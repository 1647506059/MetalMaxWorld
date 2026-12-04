import type { MapDefinition, Point } from '../../content/definitions/MapDefinition';
import { movementBarrier } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import { HERO, INVENTORY } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { fieldMarkers, FieldMarker } from './FieldGuide';

const colors = {
    void:'#182829', plain:'#758962', sand:'#b59b68', water:'#407b95', road:'#ecd99a',
    woods:'#415f50', ridge:'#746e61', building:'#af8170', floor:'#829b8f', wall:'#4a5b57',
};
type Terrain = keyof typeof colors;
const worldSurveyColors: Readonly<Record<string, Terrain>> = {
    r: 'road', m: 'ridge', f: 'woods', b: 'building', w: 'water', s: 'sand', g: 'plain',
};
interface TileRect { x:number; y:number; width:number; height:number; }
interface TerrainGroup { color:string; rects:TileRect[]; }
export interface Survey {
    bounds:TileRect; atlas:MapView['atlas']; terrain:TerrainGroup[]; markers:FieldMarker[];
    sites:FieldMarker[]; positionText:string; key:Array<{name:string;color:string}>;
}
export const surveyRoles = {site:'地标',exit:'出口',threat:'强敌',vehicle:'战车',player:'当前位置'};
export const surveyPageSize = 4;
export const surveyCanvas = {width:540,height:330};
export const surveyZoomLevels = [1, 2, 4, 8] as const;
type SurveyCanvas = typeof surveyCanvas;
export function surveyHeading(atlas: MapView['atlas']): string {
    return atlas === 'world' ? '地区地图' : atlas === 'town' ? '城镇街区图' : '室内平面图';
}
function worldTile(ground:number, road:boolean, structure:number): Terrain {
    if (road) return 'road';
    if (structure >= 97 && structure <= 102 || structure >= 46 && structure <= 55 && (structure-46)%3 === 0) return 'ridge';
    if (structure >= 44 && structure <= 55 || structure >= 107 && structure <= 114 || ground >= 103 && ground <= 106) return 'woods';
    if (structure >= 60 && structure <= 96 || structure >= 115 && structure <= 132) return 'building';
    if (ground >= 8 && ground <= 11) return 'water';
    if (ground >= 4 && ground <= 7 || ground === 126) return 'sand';
    return 'plain';
}
function townTile(ground:number,road:boolean,structure:number,walk:boolean): Terrain {
    if (structure >= 83) return 'building';
    if (structure >= 48 && structure <= 53) return 'wall';
    if (road) return 'road';
    if (ground >= 12 && ground <= 15) return 'water';
    if (ground >= 0 && ground <= 3) return 'sand';
    return walk ? 'floor' : 'wall';
}
export function hasRegionalSurvey(snapshot: ReadonlyData<Snapshot>): boolean {
    return !snapshot.flags.R01_WAKE || !!snapshot.flags.R01_HOME || !!snapshot.flags.R01_EVIDENCE || snapshot.ecs.entities.some(entity=>
        entity.components.identity?.persistentId===INVENTORY && entity.components.inventory?.items.some(item=>item.templateId==='item.r01.route_recorder'));
}
const surveyKeys:Record<MapView['atlas'], Array<[Terrain,string]>> = {
    world:[['road','道路 / 桥'],['water','水域'],['woods','林地'],['ridge','山地'],['building','建筑']],
    town:[['road','街道'],['floor','地面'],['wall','围墙 / 岩石'],['building','建筑']],
    interior:[['floor','步行区'],['road','车行区'],['wall','墙体 / 设备']],
};
export function buildRegionSurvey(map:MapDefinition, snapshot:ReadonlyData<Snapshot>, view:MapView): Survey {
    const ox = map.originX || 0, oy = map.originY || 0;
    const ground = view.layers.find(l => l.name === 'Ground')!.data;
    const roads = view.layers.find(l => l.name === 'Roads')!.data;
    const structures = view.layers.find(l => l.name === 'Structures')!.data;
    const masks = (map.concealedAreas || []).filter(a => !snapshot.flags[a.requiresFlag]);
    const gates = (map.gates || []).filter(a => !snapshot.flags[a.requiresFlag]);
    const covered = (areas:typeof masks,x:number,y:number) => areas.some(a => x>=a.x && y>=a.y && x<a.x+a.width && y<a.y+a.height);
    const vehicleFloor = new Uint8Array(view.atlas==='interior' ? map.width*map.height : 0);
    if (view.atlas==='interior') {
        const size=map.vehicleFootprint || 1;
        for (let row=0;row<=map.height-size;row++) for (let col=0;col<=map.width-size;col++) {
            const x=col+ox, y=row+oy;
            if (movementBarrier(map,{x,y},'drive',snapshot.flags) ||
                masks.some(a=>x<a.x+a.width && x+size>a.x && y<a.y+a.height && y+size>a.y)) continue;
            for (let dy=0;dy<size;dy++) {
                const start=(row+dy)*map.width+col;
                vehicleFloor.fill(1,start,start+size);
            }
        }
    }
    const groups = new Map<Terrain,TileRect[]>();
    let previous = new Map<string,TileRect>();
    for (let row=0; row<map.height; row++) {
        const next = new Map<string,TileRect>();
        let start = 0, last:Terrain = 'void';
        for (let col=0; col<=map.width; col++) {
            const i=row*map.width+col, x=col+ox, y=row+oy;
            const v=(y-view.originY)*view.width+x-view.originX;
            let tile:Terrain = 'void';
            if (col<map.width && !covered(masks,x,y)) {
                const g=ground[v]-view.firstGid, structure=structures[v]-view.firstGid;
                if (view.atlas==='world') tile=view.worldSurvey
                    ? worldSurveyColors[view.worldSurvey[v]] ?? 'void' : worldTile(g,!!roads[v],structure);
                else if (view.atlas==='town') tile=townTile(g,!!roads[v],structure,!!map.walk[i]);
                else if (covered(gates,x,y)) tile='wall';
                else if (map.walk[i]) tile=vehicleFloor[i] ? 'road' : 'floor';
                else if (structure>=0) tile='wall';
            }
            if (col===0) { last=tile; continue; }
            if (tile===last && col<map.width) continue;
            if (last!=='void') {
                const width = col-start, key = last+':'+start+':'+width;
                let rect = previous.get(key);
                if (rect) rect.height++;
                else {
                    rect = {x:start+ox,y:row+oy,width,height:1};
                    if (!groups.has(last)) groups.set(last,[]);
                    groups.get(last)!.push(rect);
                }
                next.set(key,rect);
            }
            start=col; last=tile;
        }
        previous=next;
    }
    const markers=fieldMarkers(map,snapshot), player=markers.find(m=>m.role==='player');
    const vehicle=markers.find(m=>m.role==='vehicle');
    const driving=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components.driver?.mode==='drive';
    const sites=markers.filter(m=>m.role!=='vehicle' && m.role!=='player');
    if (player) sites.sort((a,b)=>Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y));
    const positionText = (player ? '白色 · 当前位置　('+player.x+', '+player.y+')' : '') +
        (vehicle ? '\n蓝色 · '+(driving ? '驾驶中' : '停车处')+'　('+vehicle.x+', '+vehicle.y+')' : '');
    return {bounds:{x:ox,y:oy,width:map.width,height:map.height},atlas:view.atlas,markers,sites,positionText,
        terrain:Array.from(groups,([type,rects])=>({color:colors[type],rects})),
        key:surveyKeys[view.atlas].map(([type,name])=>({name,color:colors[type]}))};
}
export function surveyWindow(s:Survey,focus?:Point):TileRect {
    const b=s.bounds;
    if (!focus || s.atlas!=='world') return b;
    const width=Math.min(80,b.width), height=Math.min(52,b.height);
    return {width,height,x:Math.max(b.x,Math.min(b.x+b.width-width,Math.floor(focus.x-width/2))),
        y:Math.max(b.y,Math.min(b.y+b.height-height,Math.floor(focus.y-height/2)))};
}
export function surveyScale(window: TileRect, canvas: SurveyCanvas): number {
    return Math.min((canvas.width-12)/window.width,(canvas.height-12)/window.height);
}
export function zoomSurveyWindow(bounds: TileRect, center: Point, zoom: number, canvas: SurveyCanvas): TileRect {
    if (zoom === 1) return bounds;
    const scale = surveyScale(bounds,canvas)*zoom;
    const width = Math.min(bounds.width,(canvas.width-12)/scale);
    const height = Math.min(bounds.height,(canvas.height-12)/scale);
    return {width,height,
        x:Math.max(bounds.x,Math.min(bounds.x+bounds.width-width,center.x-width/2)),
        y:Math.max(bounds.y,Math.min(bounds.y+bounds.height-height,center.y-height/2))};
}
export type PaintSurveyRect = (color:string,x:number,y:number,width:number,height:number)=>void;
/** Project terrain and pins north-up into the active survey view. */
export function paintRegionSurvey(s:Survey, window:TileRect, selected:FieldMarker|undefined, paint:PaintSurveyRect,
    canvas = surveyCanvas):void {
    const {width,height}=canvas, scale=surveyScale(window,canvas);
    const rect: PaintSurveyRect = (color,x,y,w,h) => {
        const left = Math.max(0,x), top = Math.max(0,y);
        const right = Math.min(width,x+w), bottom = Math.min(height,y+h);
        if (right>left && bottom>top) paint(color,left,top,right-left,bottom-top);
    };
    const left=(width-window.width*scale)/2, top=(height-window.height*scale)/2;
    const screenX=(x:number)=>Math.round(left+(x-window.x)*scale), screenY=(y:number)=>Math.round(top+(y-window.y)*scale);
    const right=window.x+window.width, bottom=window.y+window.height;
    rect('#101e20',0,0,width,height);
    rect('#657a71',screenX(window.x)-1,screenY(window.y)-1,screenX(right)-screenX(window.x)+2,screenY(bottom)-screenY(window.y)+2);
    rect(colors.void,screenX(window.x),screenY(window.y),screenX(right)-screenX(window.x),screenY(bottom)-screenY(window.y));
    for (const group of s.terrain) for (const t of group.rects) {
        if (t.x>=right || t.y>=bottom || t.x+t.width<=window.x || t.y+t.height<=window.y) continue;
        const x=screenX(Math.max(window.x,t.x)), y=screenY(Math.max(window.y,t.y));
        const w=screenX(Math.min(right,t.x+t.width))-x, h=screenY(Math.min(bottom,t.y+t.height))-y;
        if (w>0 && h>0) rect(group.color,x,y,w,h);
    }
    function pin(m:FieldMarker) {
        if (m.x<window.x || m.x>=right || m.y<window.y || m.y>=bottom) return;
        const x=screenX(m.x+.5), y=screenY(m.y+.5), dark='#192322';
        const box=(c:string,dx:number,dy:number,w:number,h:number)=>rect(c,x+dx,y+dy,w,h);
        if (m.role==='vehicle') {
            box(dark,-6,-5,13,11); box(m.color,-5,-4,11,9); box(dark,-3,-2,7,5);
        } else if (m.role==='player') {
            box(dark,-2,-4,5,9); box(dark,-4,-2,9,5); box(m.color,-1,-3,3,7); box(m.color,-3,-1,7,3);
        } else if (m.role==='exit') {
            box(dark,-4,-4,9,9); box(m.color,-3,-3,7,7); box(dark,-1,-1,3,5);
        } else if (m.role==='threat') {
            box(dark,-4,-3,9,7); box(dark,-2,-5,5,11); box(m.color,-3,-2,7,5); box(m.color,-1,-4,3,9);
        } else {
            box(dark,-3,-3,7,7); box(m.color,-1,-2,3,5); box(m.color,-2,-1,5,3);
        }
    }
    for (const m of s.markers) if (m.role==='site' || m.role==='exit') pin(m);
    for (const m of s.markers) if (m.role==='threat') pin(m);
    if (selected) pin(selected);
    for (const m of s.markers) if (m.role==='vehicle' || m.role==='player') pin(m);
    if (selected && selected.x>=window.x && selected.x<right && selected.y>=window.y && selected.y<bottom) {
        const x=screenX(selected.x+.5), y=screenY(selected.y+.5);
        for (const dx of [-1,1]) for (const dy of [-1,1]) {
            rect('#fff1ba',x+(dx<0?-10:6),y+(dy<0?-10:9),5,2);
            rect('#fff1ba',x+(dx<0?-10:9),y+(dy<0?-10:6),2,5);
        }
    }
}

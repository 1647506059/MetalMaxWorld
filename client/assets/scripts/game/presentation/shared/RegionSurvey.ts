import type { Facing, MapDefinition, MapObject, MapRegistry, Point, TravelMode } from '../../content/definitions/MapDefinition';
import { surveyPath } from '../../application/Navigation';
import { HUNTER_RECYCLER } from '../../simulation/HunterStart';
import { nearVehicle } from '../../simulation/systems/VehicleSystem';
import { hubRoutes } from '../../simulation/systems/NorthernHub';
import { chapterTalkRequiresWalk } from '../../simulation/ChapterDialogue';
import { interactionInReach, movementBarrier, portalAt } from '../../content/definitions/MapDefinition';
import type { MapView } from '../../content/definitions/V1Content';
import { DIRECTIONS, HERO, INVENTORY } from '../../simulation/contracts/Contracts';
import type { Snapshot } from '../../simulation/contracts/Contracts';
import type { ReadonlyData } from '../../simulation/ecs/World';
import { bountyPoster, facedInteraction, fieldMarkers, huntingTiles, isFieldPerson, trailWaypoint } from './FieldGuide';
import type { FieldMarker, MapTrail } from './FieldGuide';

const colors = {
    void:'#182829', plain:'#758962', sand:'#b59b68', water:'#407b95', road:'#ecd99a',
    woods:'#415f50', ridge:'#746e61', building:'#af8170', floor:'#829b8f', wall:'#4a5b57',
};
type Terrain = keyof typeof colors;
const terrainLabels: Record<Terrain,string> = {
    void:'未探明',plain:'平地',sand:'沙地',water:'水域',road:'道路',woods:'林地',ridge:'山地',building:'建筑',floor:'地面',wall:'墙体',
};
const worldSurveyColors: Readonly<Record<string, Terrain>> = {
    r: 'road', m: 'ridge', f: 'woods', b: 'building', w: 'water', s: 'sand', g: 'plain',
};
interface TileRect { x:number; y:number; width:number; height:number; }
interface TerrainGroup { color:string; name:string; rects:TileRect[]; }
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
    // Town rooms reuse the street tileset, but the survey must follow the indoor collision layers.
    const atlas = map.parentTownId || map.campCode ? 'interior' : view.atlas;
    const ox = map.originX || 0, oy = map.originY || 0;
    const ground = view.layers.find(l => l.name === 'Ground')!.data;
    const roads = view.layers.find(l => l.name === 'Roads')!.data;
    const structures = view.layers.find(l => l.name === 'Structures')!.data;
    const masks = (map.concealedAreas || []).filter(a => !snapshot.flags[a.requiresFlag]);
    const gates = (map.gates || []).filter(a => !snapshot.flags[a.requiresFlag]);
    const covered = (areas:typeof masks,x:number,y:number) => areas.some(a => x>=a.x && y>=a.y && x<a.x+a.width && y<a.y+a.height);
    const vehicleFloor = new Uint8Array(atlas==='interior' ? map.width*map.height : 0);
    if (atlas==='interior') {
        const size=map.vehicleFootprint || 1;
        const markVehicle = (point:Point) => {
            const {x,y}=point;
            if (movementBarrier(map,point,'drive',snapshot.flags) ||
                masks.some(a=>x<a.x+a.width && x+size>a.x && y<a.y+a.height && y+size>a.y)) return false;
            for (let dy=0;dy<size;dy++) {
                const start=(y-oy+dy)*map.width+x-ox;
                vehicleFloor.fill(1,start,start+size);
            }
            return true;
        };
        if (map.parentTownId && map.spawns.entrance) {
            // A walk-only row of bollards can isolate otherwise drivable tiles behind the counter.
            const queue:Point[]=[map.spawns.entrance];
            const seen=new Uint8Array(vehicleFloor.length);
            for (const point of queue) {
                const col=point.x-ox,row=point.y-oy;
                if (col<0 || row<0 || col>=map.width || row>=map.height) continue;
                const index=row*map.width+col;
                if (seen[index]) continue;
                seen[index]=1;
                if (!markVehicle(point) || portalAt(map,point,snapshot.flags)) continue;
                for (const d of Object.values(DIRECTIONS)) queue.push({x:point.x+d.x,y:point.y+d.y});
            }
        } else {
            for (let row=0;row<=map.height-size;row++) for (let col=0;col<=map.width-size;col++)
                markVehicle({x:col+ox,y:row+oy});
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
                if (atlas==='world') tile=view.worldSurvey
                    ? worldSurveyColors[view.worldSurvey[v]] ?? 'void' : worldTile(g,!!roads[v],structure);
                else if (atlas==='town') tile=townTile(g,!!roads[v],structure,!!map.walk[i]);
                else if (covered(gates,x,y)) tile='wall';
                else if (map.walk[i]) tile=vehicleFloor[i] ? 'road' : 'floor';
                else if (structure>=0 || map.parentTownId && g>=0) tile='wall';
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
    const driver=snapshot.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components.driver;
    const vehicle=markers.find(m=>m.role==='vehicle' && m.id===driver?.vehicleId) ?? markers.find(m=>m.role==='vehicle');
    const driving=driver?.mode==='drive' && driver.vehicleId===vehicle?.id;
    const sites=markers.filter(m=>m.role!=='vehicle' && m.role!=='player');
    if (player) sites.sort((a,b)=>Math.hypot(a.x-player.x,a.y-player.y)-Math.hypot(b.x-player.x,b.y-player.y));
    const positionText = (player ? '白色 · 当前位置　('+player.x+', '+player.y+')' : '') +
        (vehicle ? '\n蓝色 · '+(driving ? '驾驶中' : '停车处')+'　('+vehicle.x+', '+vehicle.y+')' : '');
    return {bounds:{x:ox,y:oy,width:map.width,height:map.height},atlas,markers,sites,positionText,
        terrain:Array.from(groups,([type,rects])=>({color:colors[type],rects,
            name:surveyKeys[atlas].find(([tile])=>tile===type)?.[1] ?? terrainLabels[type]})),
        key:surveyKeys[atlas].map(([type,name])=>({name,color:colors[type]}))};
}
export function surveyWindow(s:Survey,focus?:Point):TileRect {
    const b=s.bounds;
    if (!focus || s.atlas!=='world') return b;
    const width=Math.min(80,b.width), height=Math.min(52,b.height);
    return {width,height,x:Math.max(b.x,Math.min(b.x+b.width-width,Math.floor(focus.x-width/2))),
        y:Math.max(b.y,Math.min(b.y+b.height-height,Math.floor(focus.y-height/2)))};
}
/** A map cursor can only examine the same tiles already visible on the player's chart. */
export function surveyCursor(bounds: TileRect, point: Point): Point {
    const clamp = (n:number, min:number, length:number) => Math.max(min,Math.min(min+length-1,Math.floor(n)));
    return {x:clamp(point.x,bounds.x,bounds.width),y:clamp(point.y,bounds.y,bounds.height)};
}
export function surveyReading(s: Survey, point: Point): string {
    const {x,y} = point;
    const player = s.markers.find(m=>m.role==='player');
    const location = player?.x===x && player.y===y ? player : s.markers.find(m=>m.x===x && m.y===y);
    const ground = s.terrain.find(group=>group.rects.some(r=>x>=r.x && x<r.x+r.width && y>=r.y && y<r.y+r.height));
    const title = location?.name ?? ground?.name ?? '未探明';
    const bearing = player ? [x!==player.x ? (x>player.x ? '东' : '西')+Math.abs(x-player.x) : '',
        y!==player.y ? (y>player.y ? '南' : '北')+Math.abs(y-player.y) : ''].filter(Boolean).join(' ') : '';
    return title+'　('+x+', '+y+')'+(bearing ? '　'+bearing : '');
}
export interface SurveyRoute {
    points: Point[];
    text: string;
    facing?: Facing;
    arrival?: string;
    dismountAt?: number;
    search?: Point[];
    mode: TravelMode;
}

const cardinalName:Record<Facing,string>={north:'北',east:'东',south:'南',west:'西'};
const directions=Object.keys(cardinalName) as Facing[];

/** A clerk's pin can be behind a wall. Use the actual talk/inspect rules on the visitor side. */
function approaches(map: MapDefinition, object: MapObject, mode: TravelMode, flags:Readonly<Record<string,boolean>>) {
    const size=mode==='drive' ? map.vehicleFootprint || 1 : 1;
    const points:Array<Point & {facing:Facing}>=[];
    const add=(x:number,y:number)=>{
        const pos={mapId:map.id,x,y};
        if (portalAt(map,pos,flags) || !interactionInReach(object,pos,size)) return;
        const facing=directions.find(dir=>facedInteraction(map,{...pos,facing:dir},[object.id],[object],undefined,size));
        if (facing) points.push({x,y,facing});
    };
    for (let y=object.y-1;y<=object.y+object.height;y++)
        for (let x=object.x-1;x<=object.x+object.width;x++) add(x,y);
    if (object.resident) for (const d of Object.values(DIRECTIONS))
        add(object.resident.x+d.x,object.resident.y+d.y);
    return points;
}

/** A single, read-only map leg. Turning, walking, boarding and talking remain player actions. */
export function surveyRoute(map: MapDefinition, s: ReadonlyData<Snapshot>, mark: FieldMarker): SurveyRoute | undefined {
    const hero=s.ecs.entities.find(e=>e.components.identity?.persistentId===HERO)?.components;
    const from=hero?.position, mode=hero?.driver?.mode;
    if (!from || !mode || from.mapId!==map.id) return;
    const parking=mark.role==='vehicle';
    if (parking && (mode!=='walk' || hero.driver?.vehicleId!==mark.id)) return;
    const gate=mark.role==='exit' ? portalAt(map,mark,s.flags) : undefined;
    const object=gate || mark.searchZone ? undefined : map.objects.find(o=>o.id===mark.id || 'claim.'+o.id===mark.id);
    const walkToTalk=object && chapterTalkRequiresWalk(s,object.id,map.parentTownId);
    // On the way out of the laboratory the conversation starts when the player enters
    // the old road. The resident sprite stands outside that trigger.
    const lift=object?.id==='chapter.r01.collapse' && s.flags.R01_FALL && map.spawns.lift_lower_exit;
    const meeting=object?.id===HUNTER_RECYCLER && s.flags.R01_WAKE && !s.flags.R01_HUNTER_START && !s.flags.R01_FATHER_NEWS;
    const goals=(travel:TravelMode):Array<Point & {facing?:Facing}>=>{
        if (parking) {
            // Use the same reach as the board command. The parked cell may itself be drive-only.
            const tank={...from,x:mark.x,y:mark.y}, size=map.vehicleFootprint ?? 1;
            const points:Point[]=[];
            for (let y=tank.y-1;y<=tank.y+size;y++) for (let x=tank.x-1;x<=tank.x+size;x++) {
                if (nearVehicle({...from,x,y},tank,map.vehicleFootprint) && !portalAt(map,{x,y},s.flags)) points.push({x,y});
            }
            return points;
        }
        if (gate) {
            const points:Point[]=[{x:gate.x,y:gate.y}], t=gate.trigger;
            if (t) for (let y=t.y;y<t.y+t.height;y++) for (let x=t.x;x<t.x+t.width;x++)
                if (portalAt(map,{x,y},s.flags)===gate) points.push({x,y});
            return points;
        }
        if (lift) return [lift];
        if (meeting && object) {
            const points:Point[]=[];
            for (let y=object.y;y<object.y+object.height;y++) for (let x=object.x;x<object.x+object.width;x++)
                if (!portalAt(map,{x,y},s.flags)) points.push({x,y});
            return points;
        }
        return object && !object.buried ? approaches(map,object,travel,s.flags) : [{x:mark.x,y:mark.y}];
    };
    const plan=(travel:TravelMode):SurveyRoute | undefined=>{
        const search=mark.searchZone ? huntingTiles(map,s,mark.searchZone,travel) : undefined;
        const ends:Array<Point & {facing?:Facing}>=search ?? goals(travel);
        const homeRoad=gate?.targetMapId==='r01_town' && map.id==='r01_world' && s.flags.R01_WAKE && !s.flags.R01_HOME;
        const points=surveyPath(map,from,ends,travel,s.flags,homeRoad);
        if (!points?.length) return;
        const last=points[points.length-1];
        const facing=ends.find(p=>p.x===last.x && p.y===last.y)?.facing;
        const dismount=mode==='drive' && travel==='walk';
        const park=travel==='drive' && (walkToTalk || object?.requiresMode==='walk' || object?.buried || object?.campMapId);
        const action=object?.campMapId ? '进营' : object && isFieldPerson(map,object) ? '交谈' : '调查';
        const aim=facing ? '朝'+cardinalName[facing] : '';
        const arrival=lift ? '按 E 乘梯上楼' : meeting ? '进入旧路遇见回收工' : search ? '已进猎区　走动搜寻' : parking ? '按 V 上车' : object ? (park ? '下车后' : '')+aim+'按 E '+action : undefined;
        // The factory shares the floor until the narrow stairs. Keep the walkable path
        // and mark the last square also reachable by the tank, including the current one.
        if (dismount && object?.id==='chapter.r01.factory_switch') {
            const stairs=points.findIndex((p,i)=>i>0 && !!movementBarrier(map,p,'drive',s.flags));
            if (stairs>0) {
                const dismountAt=stairs-1;
                const text=(dismountAt ? '驾车'+dismountAt+'格' : '按 V 下车')+'　步行'+(points.length-stairs)+'格';
                return {points,text,arrival,facing,mode:dismountAt ? 'drive' : 'walk',dismountAt};
            }
        }
        let text:string;
        if (points.length===1) {
            text=arrival ? (dismount ? '下车后' : '')+arrival : '已到达';
        } else {
            const dx=points[1].x-from.x,dy=points[1].y-from.y;
            let steps=1;
            while (steps+1<points.length && points[steps+1].x-points[steps].x===dx && points[steps+1].y-points[steps].y===dy) steps++;
            const dir=dx ? dx>0 ? '东' : '西' : dy>0 ? '南' : '北';
            const start=dismount ? '下车步行' : travel==='drive' ? '驾车' : '步行';
            text=(homeRoad ? '沿路' : '')+start+(points.length-1)+'格　'+(steps===points.length-1 ? '向'+dir : '先向'+dir+steps+'格');
        }
        return {points,text,facing,arrival,mode:travel,search};
    };
    return plan(mode) ?? (mode==='drive' ? plan('walk') : undefined);
}

/** Resolve on opening field commands, not every frame or movement. Use the map's actual approach square. */
export function trailSummary(maps:MapRegistry,s:ReadonlyData<Snapshot>,trail:MapTrail) {
    const map=maps[s.map.mapId], pin=trailWaypoint(maps,s,trail);
    if (!pin) return;
    const destination=fieldMarkers(map,s).find(m=>m.id===pin.id);
    if (!destination) return;
    const leg=surveyRoute(map,s,destination);
    if (trail.hub) {
        const route=hubRoutes(s.flags).find(row=>row.id===trail.hub);
        if (!route) return;
        return {heading:route.label,place:destination.role==='exit' ? destination.name : route.step,
            direction:leg?.text ?? '此处暂时无法指路'};
    }
    const poster=bountyPoster(s,trail.target);
    const collecting=poster.status==='待领';
    const notice=trail.notice && poster.status==='未读';
    const heading=trail.witness ? '找人　'+poster.witness : (notice ? '看榜　' : collecting ? '领赏　' : '追查　')+poster.name;
    const place=destination.role==='exit' ? destination.name : trail.witness ? poster.name+' · 报信人'
        : notice ? '锈河公会　野外通缉' : collecting ? '锈河公会　'+poster.payout+' G' : poster.area;
    return {heading,place,direction:leg?.text ?? '此处暂时无法指路'};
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
/** Fit both ends and all detours, using the same integer stops as the zoom keys. */
export function routeFrame(bounds:TileRect, canvas:SurveyCanvas, points:readonly Point[], mark:FieldMarker, search?:readonly Point[]) {
    let x0=mark.x,x1=x0,y0=mark.y,y1=y0;
    for (const p of search ? [...points,...search] : points) {
        x0=Math.min(x0,p.x); x1=Math.max(x1,p.x);
        y0=Math.min(y0,p.y); y1=Math.max(y1,p.y);
    }
    const center={x:(x0+x1+1)/2,y:(y0+y1+1)/2};
    const scale=surveyScale(bounds,canvas);
    let zoomIndex=0;
    for (let i=1;i<surveyZoomLevels.length;i++) {
        const cell=scale*surveyZoomLevels[i];
        // Keep enough context around a one-step doorway. The player can still zoom in further.
        if (cell>64 || (x1-x0+1)*cell>canvas.width-54 || (y1-y0+1)*cell>canvas.height-54) break;
        zoomIndex=i;
    }
    return {center,zoomIndex};
}

export type PaintSurveyRect = (color:string,x:number,y:number,width:number,height:number)=>void;
/** Project terrain and pins north-up into the active survey view. */
export function paintRegionSurvey(s:Survey, window:TileRect, selected:FieldMarker|undefined, paint:PaintSurveyRect,
    canvas = surveyCanvas, cursor?: Point, leg?: SurveyRoute):void {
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
    // Draw the path below every pin. A stepped outline keeps it visible on pale roads and dark grass.
    const route=leg?.points;
    const routeRect: PaintSurveyRect=(color,x,y,w,h)=>{
        // The terrain may be letterboxed inside the canvas, notably in portrait and at low zoom.
        const x0=Math.max(x,Math.round(left)), y0=Math.max(y,Math.round(top));
        const x1=Math.min(x+w,Math.round(width-left)),y1=Math.min(y+h,Math.round(height-top));
        if (x1>x0 && y1>y0) rect(color,x0,y0,x1-x0,y1-y0);
    };
    // Keep the terrain readable under the dots, including at the lowest world-map zoom.
    if (leg?.search) {
        const size=Math.max(1,Math.min(5,Math.round(scale/3)));
        for (const p of leg.search) {
            const x=screenX(p.x+.5)-Math.floor(size/2), y=screenY(p.y+.5)-Math.floor(size/2);
            if (size>=3) routeRect('#542b19',x-1,y-1,size+2,size+2);
            routeRect('#ff9647',x,y,size,size);
        }
    }
    if (route && route.length>1) {
        const radius=Math.max(1,Math.min(3,Math.floor(scale/9)));
        for (const outline of [true,false]) {
            const r=outline ? radius+1 : radius;
            for (let i=1;i<route.length;i++) {
                const color=outline ? '#342719' : leg.dismountAt!==undefined && i>leg.dismountAt ? '#84faff' : '#ffe560';
                const a=route[i-1], b=route[i];
                const ax=screenX(a.x+.5), ay=screenY(a.y+.5), bx=screenX(b.x+.5), by=screenY(b.y+.5);
                routeRect(color,Math.min(ax,bx)-r,Math.min(ay,by)-r,Math.abs(bx-ax)+2*r+1,Math.abs(by-ay)+2*r+1);
            }
        }
    }
    if (leg?.dismountAt && route) {
        const p=route[leg.dismountAt],r=Math.max(3,Math.min(6,Math.round(scale/4)));
        const x=screenX(p.x+.5),y=screenY(p.y+.5);
        routeRect('#102435',x-r-1,y-r-1,2*r+3,2*r+3);
        routeRect('#84faff',x-r,y-r,2*r+1,2*r+1);
        routeRect('#102435',x-r+2,y-r+2,2*r-3,2*r-3);
    }
    // A small triangle stands on the customer's tile and points across the counter or at the sign.
    if (leg?.facing && route && route.length>1 && scale>=12) {
        const p=route[route.length-1], dir=DIRECTIONS[leg.facing];
        const x=screenX(p.x+.5), y=screenY(p.y+.5), step=Math.max(1,Math.min(3,Math.floor(scale/12)));
        for (const border of [2,0]) for (let row=0;row<5;row++) {
            const half=row*step, along=(2-row)*step, total=2*half+step;
            const w=dir.x ? step : total, h=dir.y ? step : total;
            routeRect(border ? '#342719' : '#ffe560',x+dir.x*along-Math.floor(w/2)-border,
                y+dir.y*along-Math.floor(h/2)-border,w+2*border,h+2*border);
        }
    }
    // Keep pins at native size on regional maps and enlarge them in whole pixels on large cells.
    const unit = Math.max(1,Math.min(3,Math.floor(scale/16)));
    function pin(m:FieldMarker) {
        if (m.x<window.x || m.x>=right || m.y<window.y || m.y>=bottom) return;
        const x=screenX(m.x+.5), y=screenY(m.y+.5), dark='#192322';
        const bias=Math.floor(unit/2);
        const box=(c:string,dx:number,dy:number,w:number,h:number)=>rect(c,x+dx*unit-bias,y+dy*unit-bias,w*unit,h*unit);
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
    const focus = cursor ?? selected;
    if (focus && focus.x>=window.x && focus.x<right && focus.y>=window.y && focus.y<bottom) {
        const x=screenX(focus.x+.5), y=screenY(focus.y+.5);
        if (cursor) {
            rect('#13202a',x-2,y-2,5,5);
            rect('#fff1ba',x-1,y-1,3,3);
        }
        const radius=Math.max(10,7*unit+1), arm=4+unit, line=unit===3 ? 3 : 2;
        for (const dx of [-1,1]) for (const dy of [-1,1]) {
            const left=x+dx*radius, top=y+dy*radius;
            rect('#fff1ba',left+(dx<0?0:1-arm),top+(dy<0?0:1-line),arm,line);
            rect('#fff1ba',left+(dx<0?0:1-line),top+(dy<0?0:1-arm),line,arm);
        }
    }
}

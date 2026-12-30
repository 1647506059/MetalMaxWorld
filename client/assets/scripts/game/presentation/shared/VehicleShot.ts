import type { BattleFrame, BattleMuzzle, BattleShape, BattleVisualData } from './BattleScene';
import { CANNON_FRAME_MS } from './VehicleSound';

// The silhouettes and muzzle counts follow art/vehicle_armament_v2/design/weapon-designs.tsv.
// Each pattern changes the path from the real mount, never the damage count.
type Flight = 'burst' | 'beam' | 'arc' | 'flame' | 'rocket' | 'lob' | 'shell';
export type Path = {flight:Flight; count:number; lift:number; label:string};
const path = (flight:Flight,count:number,lift:number,label:string):Path=>({flight,count,lift,label});
const paths:Record<string,Path>={
    'item.r01.20mm':path('burst',3,0,'三发点射'),
    'item.machine_gun':path('burst',3,0,'三发点射'),
    'item.fc.67':path('burst',5,0,'五发连射'),
    'item.pine.chain_gun':path('burst',3,0,'三发点射'),
    'item.fc.69':path('burst',2,0,'双管连射'),
    'item.dune.twin_gun':path('burst',2,0,'双管连射'),
    'item.fc.6b':path('burst',3,0,'三发点射'),
    'item.fc.6c':path('beam',1,0,'直射光束'),
    'item.fc.6d':path('beam',2,0,'双束扫描'),
    'item.fc.6e':path('burst',3,0,'三发点射'),
    'item.fc.6f':path('arc',1,10,'电弧直击'),
    'item.fc.70':path('burst',2,0,'双发连射'),
    'item.fc.71':path('burst',3,0,'三发点射'),
    'item.fc.72':path('flame',1,5,'火焰喷射'),
    'item.fc.73':path('arc',3,14,'三路放电'),
    'item.fc.74':path('burst',2,0,'双管连射'),
    'item.bridge.riveter':path('burst',3,0,'铆钉点射'),
    'item.missile':path('rocket',1,64,'弧线导弹'),
    'item.r01.impulse_bay':path('flame',1,10,'火焰喷射'),
    'item.fc.57':path('lob',1,48,'短程抛射'),
    'item.fc.58':path('rocket',2,62,'双舱齐射'),
    'item.fc.59':path('arc',2,16,'双路放电'),
    'item.fc.5a':path('lob',1,84,'高抛汽弹'),
    'item.fc.5b':path('rocket',1,38,'低弧导弹'),
    'item.fc.5c':path('beam',1,0,'聚能光束'),
    'item.fc.5d':path('flame',1,18,'高压喷火'),
    'item.fc.5e':path('rocket',3,78,'三舱扇射'),
    'item.fc.5f':path('arc',1,19,'高压电弧'),
    'item.fc.60':path('shell',1,0,'重弹直射'),
    'item.fc.61':path('flame',3,12,'扇面喷火'),
    'item.fc.62':path('rocket',2,88,'双弹高射'),
    'item.fc.63':path('rocket',2,48,'双弹截击'),
    'item.fc.64':path('rocket',3,52,'阶梯齐射'),
};
export const vehicleShot=(id:string|undefined):Path|undefined=>id ? paths[id] : undefined;
const bursts:Record<number,{fire:number;land:number}[]> = {
    2:[{fire:100,land:250},{fire:187,land:300}],
    3:[{fire:100,land:252},{fire:155,land:275},{fire:210,land:300}],
    5:[{fire:100,land:220},{fire:131,land:240},{fire:162,land:260},{fire:193,land:280},{fire:224,land:300}],
};
export function firingSequence(style?:Path) {
    return bursts[style?.flight==='burst' ? style.count : 3];
}

/** A continuous stepped line between adjacent pixels, with no loose particles. */
function line(out:BattleShape[],a:BattleMuzzle,b:BattleMuzzle,color:string,size:number,alpha:number) {
    const length=Math.max(Math.abs(b.x-a.x),Math.abs(b.y-a.y));
    const steps=Math.max(1,Math.ceil(length/size));
    let previous:BattleShape | undefined;
    for(let i=0;i<=steps;i++){
        const x=Math.round(a.x+(b.x-a.x)*i/steps-size/2), y=Math.round(a.y+(b.y-a.y)*i/steps-size/2);
        if(previous && previous.y===y){
            const right=Math.max(previous.x+previous.w,x+size);
            previous.x=Math.min(previous.x,x);previous.w=right-previous.x;
        }else{
            previous={x,y,w:size,h:size,color,alpha};out.push(previous);
        }
    }
}

type Atlas = BattleVisualData['effects'] | undefined;

// Coordinates refer to the visible left-facing artwork, not its source-sheet cell.
export function stamp(frame: BattleFrame, atlas: Atlas, key: string, at: BattleMuzzle, scale: number,
    alpha=1, anchor: 'center'|'mouth'|'floor'='center'): void {
    const rect=atlas?.shots?.[key];
    if (!rect) return;
    const w=rect.w*scale,h=rect.h*scale;
    const x=Math.round(at.x-(anchor==='mouth'?w-scale:w/2));
    const y=Math.round(at.y-(anchor==='floor'?h:h/2));
    frame.sprites.push({texture:'battle-effects',frame:rect,x,y,w,h,alpha});
}

export function drawCannonFlight(frame:BattleFrame,atlas:Atlas,origin:BattleMuzzle,barrel:BattleMuzzle,
    target:BattleMuzzle,age:number,flight:number,clip:string,reduced:boolean):void {
    if (age<0 || age>=flight) return;
    const t=age/flight, tick=Math.floor(age/CANNON_FRAME_MS+1e-7);
    // The shell is masked by muzzle flash on the first frame. Only the flash recoils with the gun.
    if(tick>0 || reduced)stamp(frame,atlas,'shell',{
        x:origin.x+(target.x-origin.x)*t, y:origin.y+(target.y-origin.y)*t,
    },clip==='cannon-hit-01'?1:2);
    if(!reduced && tick<5)stamp(frame,atlas,tick<2?'muzzle':'spark',barrel,clip==='cannon-hit-ground'?3:2,1,'mouth');
}

export function drawMountedBurst(frame: BattleFrame, atlas: Atlas, style: Path | undefined,
    muzzle: BattleMuzzle, origin: BattleMuzzle, target: BattleMuzzle, elapsed: number, reduced: boolean): void {
    const rounds=firingSequence(style);
    for (const {fire,land} of reduced ? rounds.slice(-1) : rounds) {
        if (elapsed<fire || elapsed>=land) continue;
        const t=(elapsed-fire)/(land-fire);
        stamp(frame,atlas,'tracer',{x:origin.x+(target.x-origin.x)*t,y:origin.y+(target.y-origin.y)*t},2,reduced ? .65 : 1);
        if(!reduced && elapsed<fire+28)stamp(frame,atlas,'spark',muzzle,2,1,'mouth');
    }
}

export function contactArt(style?:Path): 'fire'|'arc'|undefined {
    return style?.flight==='flame'?'fire':style?.flight==='arc'?'arc':undefined;
}

// The source contains a rising and falling pillar and two alternating discharge poses.
// End both contacts before the final clear tick, including on subsequent group targets.
export function drawWeaponContact(frame:BattleFrame,atlas:Atlas,style:Path|undefined,target:BattleMuzzle & {h:number},
    age:number,reduced:boolean,secondary:boolean):boolean {
    const key=contactArt(style), timeline=key && atlas?.contacts?.[key];
    if(!timeline?.length) return false;
    if(age<0 || age+1e-7>=32*CANNON_FRAME_MS)return true;
    let end=0;
    const id=reduced ? (key==='fire'?'fire5':'arcA') :
        timeline.find(s=>age+1e-7<(end+=s.durationMs))?.frame;
    if(id){
        if(key==='fire')stamp(frame,atlas,id,{x:target.x,y:target.y+target.h*.55},secondary ? 2 : 3,1,'floor');
        else stamp(frame,atlas,id,target,3);
    }
    return true;
}

export function drawVehicleFlight(frame:BattleFrame,atlas:Atlas,style:Path,from:BattleMuzzle,to:BattleMuzzle,
    elapsed:number,launch:number,impact:number,reduced:boolean):void {
    if (elapsed<launch || elapsed>=impact) return;
    const t=(elapsed-launch)/(impact-launch),count=reduced ? 1 : style.count;
    const dx=to.x-from.x,dy=to.y-from.y;
    const alpha=reduced ? .65 : 1, out=frame.over;
    const at=(u:number,lift=0)=>({x:from.x+dx*u,y:from.y+dy*u-4*lift*u*(1-u)});
    const alternate=!reduced && Math.floor((elapsed-launch)/(CANNON_FRAME_MS*2))%2===1;
    for(let i=0;i<count;i++){
        const lane=i-(count-1)/2;
        const lift=reduced?0:Math.min(style.lift+lane*30,Math.max(0,Math.min(from.y,to.y)-16));
        if(style.flight==='rocket'||style.flight==='lob'||style.flight==='shell'||style.flight==='flame'){
            const key=style.flight==='rocket'?(alternate?'rocketB':'rocketA'):
                style.flight==='flame'?(alternate?'flameB':'flameA'):style.flight==='lob'?'round':'shell';
            stamp(frame,atlas,key,at(t,lift),2,alpha);
            continue;
        }
        // Stop short of the target until the simulation's impact time.
        const end=1-(1-t)*(1-t);
        const segments=style.flight==='arc'?12:8;
        let previous=at(0);
        for(let j=1;j<=segments;j++){
            const u=end*j/segments;
            const p=at(u);
            const envelope=4*u*(1-u);
            const arc=style.flight==='arc'&&!reduced ? (j%2?1:-1)*style.lift*(.5+.5*Math.sin(j*7+i+elapsed/38)) : 0;
            p.y-=envelope*(lane*22+arc);
            line(out,previous,p,style.flight==='arc'?'#4693ee':'#ed4568',5,alpha);
            line(out,previous,p,'#fcfbee',2,alpha);
            previous=p;
        }
    }
}

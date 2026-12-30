import type { BattleFrame, BattleMuzzle, BattleVisualData } from './BattleScene';
import { CANNON_FRAME_MS as tick, type WeaponSound } from './VehicleSound';
import { drawAtlasCannonImpact } from './CannonImpact';
import { drawVehicleFlight, drawWeaponContact, stamp, type Path } from './VehicleShot';

type Flight = 'sling'|'bow'|'bullet'|'axe'|'blade'|'return'|'wave'|'beam'|'mortar'|'flame'|'rocket'|'flare'|'shell';
type Sound = WeaponSound['key'];
type Point = BattleMuzzle & {w:number;h:number};
type Atlas = BattleVisualData['effects'] | undefined;
export interface PersonalShot {
    label:string;
    flight:Flight;
    hand:string;
    count:number;
    impact:number;
    fire?:Sound;
    hit:Sound;
}

const launch=100;
const weapon=(label:string,flight:Flight,hand:string,frames:number,fire:Sound|undefined,hit:Sound,count=1):PersonalShot=>
    ({label,flight,hand,count,impact:launch+frames*tick,fire,hit});

// IDs follow personal-equipment.tsv. Use the chapter's actual weapon type when the
// source selector is shared by otherwise unrelated equipment (e.g. axe and machine gun).
const patterns:Record<string,PersonalShot>={
    'item.fc.29':weapon('弹弓抛射','sling','sling',26,'shot','impact'),
    'item.r01.default_sidearm':weapon('弩箭直射','bow','bow',23,'shot','boltHit'),
    'item.r01.carbine':weapon('短枪单发','bullet','pistol',13,'burstShot','impact'),
    'item.fc.2c':weapon('战斧劈砍','axe','axeReady',15,undefined,'bladeHit'),
    'item.r02.short_rifle':weapon('火枪单发','bullet','rifle',28,'powderShot','impact'),
    'item.fc.2e':weapon('回旋投掷','return','returnA',31,'shot','bladeHit'),
    'item.fc.2f':weapon('钢刀快斩','blade','bladeHigh',12,undefined,'bladeHit'),
    'item.r01.cluster_blaster':weapon('长枪双发','bullet','rifle',17,'burstShot','impact',2),
    'item.fc.31':weapon('机枪连射','bullet','rifle',22,'burstShot','impact',5),
    'item.pine.hunter_rifle':weapon('弹筒抛射','mortar','tube',32,'powderShot','cannonImpact'),
    'item.fc.33':weapon('来福枪瞄射','bullet','rifle',20,'powderShot','boltHit'),
    'item.pine.rivet_blaster':weapon('排炮齐射','bullet','tube',20,'burstShot','impact',3),
    'item.fc.35':weapon('军刀横斩','blade','bladeUp',14,undefined,'bladeHit'),
    'item.dune.caravan_rifle':weapon('声纳脉冲','wave','tube',42,'beamFire','beamImpact',3),
    'item.dune.scattergun':weapon('扇面喷火','flame','tube',35,'flameJet','flameJet',2),
    'item.dune.rail_rifle':weapon('中子束','beam','rifle',32,'beamFire','beamImpact'),
    'item.fc.39':weapon('重弹抛射','mortar','tube',31,'powderShot','cannonImpact'),
    'item.fc.3a':weapon('扩散音波','wave','tube',42,'beamFire','beamImpact',5),
    'item.fc.3b':weapon('宝刀重斩','blade','bladeHigh',17,undefined,'bladeHit',2),
    'item.fc.3c':weapon('火箭推进','rocket','tube',41,'launcher','cannonImpact'),
    'item.fc.3d':weapon('穿甲直射','shell','tube',49,'launcher','cannonImpact'),
    'item.fc.3e':weapon('飞龙火焰','flame','tube',44,'flameJet','flameJet',3),
    'item.fc.3f':weapon('迫击炮高抛','mortar','tube',44,'rocketFire','cannonImpact'),
    'item.fc.40':weapon('突进斩击','blade','bladeUp',18,undefined,'bladeHit',2),
    'item.tower.flare':weapon('标灯照明','flare','pistol',24,'powderShot','impact'),
    'item.fc.23':weapon('激光扫射','beam','tube',56,'beamFire','groundImpact',3),
    'item.fc.24':weapon('双束激光','beam','tube',41,'beamFire','groundImpact',2),
    'item.fc.25':weapon('激光聚焦','beam','tube',33,'beamFire','groundImpact'),
    'item.fc.26':weapon('激光扫射','beam','tube',56,'beamFire','groundImpact',3),
    'item.fc.27':weapon('双束激光','beam','tube',41,'beamFire','groundImpact',2),
    'item.fc.28':weapon('激光聚焦','beam','tube',33,'beamFire','groundImpact'),
};
export const personalShot=(id?:string):PersonalShot|undefined=>id?patterns[id]:undefined;
const melee=(p:PersonalShot)=>p.flight==='blade'||p.flight==='axe';
const fireTimes=(p:PersonalShot)=>Array.from({length:p.flight==='bullet'?p.count:1},(_,i)=>launch+46*i);
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const smooth=(t:number)=>t*t*(3-2*t);
const mix=(from:number,to:number,t:number)=>from+(to-from)*t;
export function personalSounds(p:PersonalShot,primary:boolean,hit:boolean):WeaponSound[] {
    const cues:WeaponSound[]=[];
    if(primary && p.fire){
        for(const at of fireTimes(p))cues.push({at,key:p.fire});
        if(p.flight==='rocket')cues.push({at:launch+6*tick,key:'rocketFire'});
    }
    if(hit)cues.push({at:primary?p.impact:0,key:p.hit});
    return cues;
}
export function personalDuration(p:PersonalShot,primary:boolean):number {
    const tail=p.flight==='return'?p.impact-launch+90:
        ['rocket','shell','mortar','flame','beam'].includes(p.flight)?33*tick:320;
    return primary?Math.max(850,p.impact+tail):tail;
}

/** Keep a ranged weapon on its owner's hand. A blade user steps up to the selected target and returns. */
export function personalPosition(p:PersonalShot,home:Point,target:Point,elapsed:number,reduced:boolean):Point {
    if(reduced)return home;
    if(melee(p)){
        const t=smooth(clamp(Math.min(elapsed/(p.impact-38),1-(elapsed-p.impact-95)/310)));
        const reach=Math.min(home.x,target.x+Math.min(110,target.w*.42+home.w*.6));
        return {...home,x:Math.round(mix(home.x,reach,t)),y:Math.round(mix(home.y,target.y+target.h*.32-home.h*.2,t))};
    }
    const t=smooth(clamp(Math.min(elapsed/launch,1-(elapsed-p.impact)/200)));
    return {...home,x:home.x-Math.round(10*t)};
}

function path(p:PersonalShot):Path {
    const flight=p.flight==='mortar'?'lob':p.flight==='beam'?'beam':p.flight==='rocket'?'rocket':
        p.flight==='flame'?'flame':'shell';
    return {flight,count:p.count,label:p.label,lift:flight==='lob'?(p.impact>720?140:84):flight==='rocket'?48:flight==='flame'?12:0};
}
export function drawPersonalShot(frame:BattleFrame,atlas:Atlas,p:PersonalShot,actor:Point,target:Point,
    primary:boolean,miss:boolean,elapsed:number,reduced:boolean):void {
    const age=elapsed-(primary?p.impact:0);
    const to=miss?{x:Math.max(28,target.x-target.w*.62),y:Math.max(22,target.y-target.h*.62)}:target;
    const hand={x:actor.x-actor.w*.14,y:actor.y+actor.h*.045};
    const scale=actor.w>=75?3:2;
    const draw=(key:string,at:BattleMuzzle,size=scale)=>stamp(frame,atlas,key,at,size);
    if(primary && elapsed>=42 && age<170){
        if(melee(p)){
            const ready=age<-88 || reduced;
            const swing=p.flight==='axe'?(age<-35?'axeSwing':'axeDown'):(age<-35?'bladeUp':'bladeOut');
            const key=ready?p.hand:swing;
            const size=scale+1;
            draw(key,{x:hand.x-(ready?7:14),y:hand.y-(ready||key==='bladeUp'?17:3)},size);
        } else if(p.flight!=='return'||elapsed<launch){
            const key=p.flight==='bow'&&elapsed<launch?'bowLoaded':p.hand;
            const width=atlas?.shots?.[key]?.w??0;
            const recoil=!reduced && fireTimes(p).some(at=>elapsed>=at&&elapsed<at+32)?3:0;
            draw(key,{x:hand.x-width*scale/2+recoil,y:hand.y});
        }
    }
    const from={x:hand.x-(atlas?.shots?.[p.hand]?.w??0)*scale,y:hand.y};
    if(primary && elapsed>=launch && !melee(p)){
        const t=clamp((elapsed-launch)/(p.impact-launch));
        const point=(u:number,lift=0)=>({x:mix(from.x,to.x,u),y:mix(from.y,to.y,u)-4*lift*u*(1-u)});
        if(p.flight==='return'){
            const back=clamp(age/(p.impact-launch));
            if(back<1)draw(reduced?'returnA':['returnA','returnB','returnC','returnD'][Math.floor(elapsed/55)%4],
                point(age<0?t:1-back,reduced?0:age<0?62:-34),3);
        } else if(age<0){
            switch(p.flight){
                case 'bullet':
                    for(const fire of fireTimes(p)){
                        if(elapsed<fire)continue;
                        const u=(elapsed-fire)/(p.impact-fire);
                        if(!reduced && elapsed<fire+32)draw('shotFlash',from);
                        if(!reduced||fire===launch)draw(p.hand==='tube'?'lightSlug':'tracer',point(u),2);
                    }
                    break;
                case 'bow': draw('bolt',point(t));break;
                case 'sling': draw('pellet',point(t,reduced?0:45),4);break;
                case 'wave':
                    for(let i=0;i<(reduced?1:p.count);i++){
                        const u=t-i*.115;
                        if(u>=0)draw('wave'+Math.min(4,1+Math.floor(u*4)),point(u),2);
                    }
                    break;
                case 'flare':draw('flareOrb',point(t,reduced?0:75),2);break;
                default:drawVehicleFlight(frame,atlas,path(p),from,to,elapsed,launch,p.impact,reduced);
            }
        }
    }
    if(age<0 || miss)return;
    if(p.flight==='flame'){
        drawWeaponContact(frame,atlas,path(p),target,age,reduced,true);
    }else if(['rocket','mortar','shell','beam'].includes(p.flight)){
        drawAtlasCannonImpact(frame,atlas,target,age,p.hit==='groundImpact'||p.flight==='shell'?'cannon-hit-27':'cannon-hit-01',reduced,2);
    }else if(age<220){
        if(melee(p)||p.flight==='return'){
            draw('cut',target,p.flight==='axe'&&!reduced?3:2);
            if(!reduced && p.count===2 && age>=65)draw('cut',{x:target.x-14,y:target.y+3},2);
        }else if(p.flight==='wave')draw(p.count===5?'blueWave':'redWave',target,2);
        else if(p.flight==='flare')draw('flareRing',target,reduced?2:Math.min(4,2+Math.floor(age/65)));
        else draw('chipHit',target,3);
    }
}

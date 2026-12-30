// Only existing, non-musical project clips. Archive numbers and driver IDs are different.
export const CANNON_FRAME_MS = 1000 / 60.0988138974405;
export const vehicleClips = {
    burstShot:   { file:'sfx-03', driver:'1D', fallback:'shot' },
    rocketFire:  { file:'sfx-05', driver:'1F', fallback:'cannon' },
    launcher:    { file:'sfx-06', driver:'20', fallback:'cannon' },
    beamFire:    { file:'sfx-07', driver:'21', fallback:'shot' },
    beamImpact:  { file:'sfx-08', driver:'22', fallback:'impact' },
    bladeHit:   { file:'sfx-09', driver:'23', fallback:'impact' },
    powderShot: { file:'sfx-10', driver:'24', fallback:'shot' },
    boltHit:    { file:'sfx-16', driver:'2A', fallback:'impact' },
    flameJet:    { file:'sfx-11', driver:'25', fallback:'spray' },
    groundImpact:{ file:'sfx-19', driver:'2D', fallback:'cannonImpact' },
    interceptHit:{ file:'sfx-20', driver:'2F', fallback:'cannonImpact' },
    discharge:   { file:'sfx-22', driver:'31', fallback:'shot' },
    heavyLaunch: { file:'sfx-47', driver:'5D', fallback:'cannon' },
} as const;

type Clip = keyof typeof vehicleClips | 'cannon' | 'cannonImpact' | 'impact' | 'shot' | 'guidance';
interface Pattern {
    label: string;
    // Ticks from the first launch request, or from first contact for the hit sequence.
    fire: readonly (readonly [number, Clip])[];
    hit: readonly (readonly [number, Clip])[];
    flight?: number;
}
const patterns = {
    '02': {label:'点射', fire:[[0,'burstShot']], hit:[[0,'impact']]},
    '03': {label:'弹射', fire:[[0,'rocketFire']], hit:[[0,'cannonImpact']], flight:44},
    '04': {label:'喷火', fire:[[0,'flameJet']], hit:[[0,'flameJet']], flight:44},
    '05': {label:'重弹地爆', fire:[[0,'cannon']], hit:[[0,'groundImpact']], flight:34},
    '07': {label:'光束与三段命中', fire:[[0,'beamFire']], hit:[[0,'beamImpact'],[12,'beamImpact'],[24,'beamImpact']], flight:32},
    '0C': {label:'五段放电', fire:[[0,'discharge'],[2,'discharge'],[4,'discharge'],[6,'discharge'],[8,'discharge']], hit:[], flight:36},
    '0D': {label:'重炮', fire:[[0,'heavyLaunch']], hit:[[0,'cannonImpact']], flight:35},
    '0E': {label:'导弹地爆', fire:[[0,'rocketFire']], hit:[[0,'groundImpact']], flight:47},
    '0F': {label:'点火与推进', fire:[[0,'launcher'],[6,'rocketFire']], hit:[[0,'cannonImpact']], flight:41},
    '16': {label:'汽弹引燃', fire:[[0,'cannon']], hit:[[0,'flameJet']], flight:44},
    // 2E is a sustained effect. Bound the project's pulse to the flight, then trigger 2F only on a hit.
    '1B': {label:'引导脉冲（项目合成）与截击命中', fire:[[0,'guidance']], hit:[[0,'interceptHit']], flight:42},
    '3E': {label:'电光地爆', fire:[[0,'beamFire']], hit:[[0,'groundImpact']], flight:41},
} as const;
export type SoundPattern = keyof typeof patterns;

// Source equipment numbers in vehicle-equipment.tsv, in order from 55 to 74 hex.
// The chapter's riveter has no source number. It follows the mounted burst timing.
const selectors: readonly SoundPattern[] = [
    '0F','04','03','0F','3E','16','03','1B','04','05','0C','0D','04','0C','1B','0E',
    '02','02','02','02','02','02','02','07','07','02','0C','02','02','04','0C','02',
];
export function weaponSelector(sourceId?:string, id?:string): SoundPattern | undefined {
    if(id==='item.bridge.riveter')return '02';
    return sourceId ? selectors[parseInt(sourceId,16)-0x55] : undefined;
}

export interface WeaponSound { at: number; key: Clip }
export function soundPattern(code:SoundPattern):Pattern { return patterns[code]; }
export function weaponSounds(code:SoundPattern,launch:number,impact:number,contact:boolean,
    rounds:readonly {fire:number}[]):WeaponSound[] {
    const pattern=soundPattern(code);
    const events:WeaponSound[]=[];
    if(launch>0) {
        // Match each muzzle flash on our two-, three- and five-round versions of 02.
        if(code==='02') for(const shot of rounds)events.push({at:shot.fire,key:'burstShot'});
        else for(const [tick,key] of pattern.fire)events.push({at:launch+tick*CANNON_FRAME_MS,key});
    }
    if(contact) for(const [tick,key] of pattern.hit)events.push({at:impact+tick*CANNON_FRAME_MS,key});
    return events;
}

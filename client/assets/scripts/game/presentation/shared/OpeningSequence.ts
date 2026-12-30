import { chapterLine } from '../../simulation/ChapterDialogue';

export interface OpeningFrame {
    shot:number;
    t:number;
    duration:number;
    caption:string;
    skip:boolean;
}

// Each tuple is the start of a new narrated sentence and the plate under it.
const story:ReadonlyArray<[number,number,string]>=[
    [0,0,'ruins'],[6.5,1,'mainframe'],[15,2,'patrol'],[21.6,2,'beasts'],
    [25.8,3,'well'],[31.7,4,'bounty'],[35.4,4,'hunters'],[41,5,'convoy'],
    [45.2,6,'winter'],[49,6,'medicine'],[54.9,7,'drivers'],[59.6,8,'ledger'],
];
export const OPENING_DURATION=64;
export const OPENING_PLATES=story[story.length-1][1]+1;

/** A presentation-only clock. Replay, pausing and skipping never instantiate a world. */
export class OpeningSequence {
    private time=0;
    private lastPlayback=0;
    private stalled=0;
    private skipping=false;
    private paused=false;
    private done=false;
    get stopped():boolean { return this.paused || this.skipping; }
    get finished():boolean { return this.done; }
    get frame():OpeningFrame {
        let index=0;
        while (index+1<story.length && this.time>=story[index+1][0]) index++;
        const [start,shot,key]=story[index];
        const end=story[index+1]?.[0] ?? OPENING_DURATION;
        return {shot,t:this.time-start,duration:end-start,caption:chapterLine('film.'+key),skip:this.skipping};
    }
    pause(value:boolean):void { this.paused=value; }
    press(confirm:boolean):void {
        if (this.done || this.paused) return;
        if (!this.skipping) this.skipping=true;
        else if (confirm) this.done=true;
        else this.skipping=false;
    }
    advance(seconds:number, playback?:number):void {
        if (this.done || this.paused || this.skipping || !Number.isFinite(seconds) || seconds<=0) return;
        // Creator can shorten a long frame while the audio keeps playing.
        const position=playback!==undefined && Number.isFinite(playback) && playback>0 && playback<=OPENING_DURATION
            ? playback : undefined;
        if (position!==undefined && position>this.lastPlayback) {
            this.lastPlayback=position;
            this.stalled=0;
            this.time=Math.max(this.time,position);
        } else {
            // Coarse audio clocks can repeat samples. Never hang if the clock stops.
            this.stalled+=seconds;
            if (position===this.lastPlayback && this.stalled<=.2) return;
            this.time+=this.stalled;
            this.stalled=0;
        }
        this.time=Math.min(OPENING_DURATION,this.time);
        this.done=this.time>=OPENING_DURATION-1e-6;
    }
}

'use strict';
window.CharacterSprites=(()=>{
    const assets=new Map();
    function select(asset,action,facing){
        const keys=Object.keys(asset.animations),alias={south:'down',north:'up',east:'right',west:'left'}[facing];
        return keys.find(k=>{const words=k.split(/[._-]/);return words.includes(action)&&(words.includes(facing)||words.includes(alias));});
    }
    async function load(){
        const response=await fetch('/character-index.json');if(!response.ok)return;
        const index=await response.json();
        await Promise.all(index.characters.map(async entry=>{
            const base=`/character-assets/${entry.id}/`,manifest=await fetch(base+entry.manifest).then(r=>{if(!r.ok)throw Error('Animation manifest missing');return r.json();});
            const image=new Image();image.src=base+(manifest.atlasFile||manifest.meta.image);await image.decode();
            assets.set(entry.id,{image,manifest,animations:manifest.animations,frames:manifest.frames});
        }));
    }
    const ready=load().catch(error=>console.warn('Character animation load:',error.message));
    function draw(ctx,id,x,y,action='idle',facing='south',time=performance.now()){
        const asset=assets.get(id);if(!asset)return false;
        let name=select(asset,action,facing)||select(asset,'idle',facing)||Object.keys(asset.animations)[0];
        if(action==='special')name=Object.keys(asset.animations).find(k=>!k.includes('idle')&&!k.includes('walk'))||name;
        const clip=asset.animations[name];if(!clip?.frames?.length)return false;
        const durations=clip.durationsMs||clip.frames.map(()=>1000/(clip.fps||8));const total=durations.reduce((a,b)=>a+b,0);let position=time%total,index=0;
        while(index<clip.frames.length-1&&position>=durations[index])position-=durations[index++];
        const frame=asset.frames[clip.frames[index]],r=frame?.frame||frame;if(!r)return false;
        const width=r.w||r.width,height=r.h||r.height;
        const baseline=(asset.manifest.meta?.nativeFootBaseline??asset.manifest.meta?.nativeFrameSize?.h??32)*2;
        ctx.imageSmoothingEnabled=false;ctx.drawImage(asset.image,r.x,r.y,width,height,x*32+16-32,y*32+32-baseline,64,64);return true;
    }
    return {ready,draw};
})();

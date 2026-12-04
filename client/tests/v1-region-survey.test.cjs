const test = require('node:test');
const assert = require('node:assert/strict');
const { build } = require('../tools/export-v1-content.cjs');
const { GameWorld } = require('../.logic-build/simulation/GameWorld');
const { loadPresentation } = require('./helpers/presentation-loader.cjs');
const { buildRegionSurvey,paintRegionSurvey,surveyCanvas,surveyScale,surveyWindow,zoomSurveyWindow } = loadPresentation('presentation/shared/RegionSurvey.ts');
const {maps,views}=build();
const inside=(r,x,y)=>x>=r.x && x<r.x+r.width && y>=r.y && y<r.y+r.height;

test('survey magnification holds the requested scale, clamps panning and clips edge markers',()=>{
    const bounds={x:-96,y:-52,width:320,height:288};
    const canvas={width:850,height:460};
    const center={x:20,y:30};
    assert.deepEqual(zoomSurveyWindow(bounds,center,1,canvas),bounds);
    for (const zoom of [2,4,8]) {
        const area=zoomSurveyWindow(bounds,center,zoom,canvas);
        assert.ok(inside(area,center.x,center.y));
        assert.ok(Math.abs(surveyScale(area,canvas)/surveyScale(bounds,canvas)-zoom)<1e-10);
        assert.equal(zoomSurveyWindow(bounds,{x:-999,y:-999},zoom,canvas).x,bounds.x);
        const far=zoomSurveyWindow(bounds,{x:999,y:999},zoom,canvas);
        assert.equal(far.y+far.height,bounds.y+bounds.height);
    }
    const marker={id:'edge',name:'边缘',x:bounds.x,y:bounds.y,role:'exit',color:'#ff0000'};
    const area=zoomSurveyWindow(bounds,marker,8,canvas);
    const rectangles=[];
    paintRegionSurvey({terrain:[],markers:[marker]},area,marker,(color,x,y,w,h)=>{
        assert.ok(x>=0 && y>=0 && x+w<=canvas.width && y+h<=canvas.height);
        rectangles.push(color);
    },canvas);
    assert.ok(rectangles.includes(marker.color));
});

test('the survey takes its road, river, woodland and ridge colors from the authored overworld layers and projects negative coordinates',()=>{
    const {r01_lab,...legacyMaps}=maps;
    const map=maps.r01_world, view=views[map.id], snapshot=new GameWorld(legacyMaps).snapshot();
    const s=buildRegionSurvey(map,snapshot,view);
    assert.ok(s.bounds.x<0 && s.bounds.y<0 && s.sites.length>20);
    assert.ok(s.sites.some(m=>m.x<0 && m.y<0));
    const pixel=(i)=>s.terrain.find(group=>group.rects.some(r=>inside(r,map.originX+i%map.width,map.originY+Math.floor(i/map.width))))?.color;
    const layers=Object.fromEntries(view.layers.map(layer=>[layer.name,layer.data]));
    const samples=[['道路 / 桥',i=>layers.Roads[i]!==0],['水域',i=>layers.Ground[i]===view.firstGid+8 && !layers.Roads[i] && !layers.Structures[i]],
        ['山地',i=>layers.Structures[i]===view.firstGid+46 && !layers.Roads[i]],['林地',i=>layers.Structures[i]===view.firstGid+45 && !layers.Roads[i]]];
    for (const [key,match] of samples) {
        const i=layers.Ground.findIndex((_,i)=>match(i)); assert.ok(i>=0,key);
        assert.equal(pixel(i),s.key.find(k=>k.name===key).color);
    }
    const selected=s.sites.find(m=>m.x<0), local=surveyWindow(s,selected);
    assert.ok(inside(local,selected.x,selected.y) && local.width<s.bounds.width);
    const player=s.markers.find(m=>m.role==='player'), vehicle=s.markers.find(m=>m.role==='vehicle');
    assert.equal(player.x,vehicle.x); assert.equal(player.y,vehicle.y);
    const window=surveyWindow(s,player), bitmap=new Array(surveyCanvas.width*surveyCanvas.height);
    paintRegionSurvey(s,window,player,(c,x,y,w,h)=>{
        for(let row=y;row<y+h;row++) bitmap.fill(c,row*surveyCanvas.width+x,row*surveyCanvas.width+x+w);
    });
    assert.ok(bitmap.includes(player.color) && bitmap.includes(vehicle.color),'the player and boarded vehicle are legible at their shared point');
});
test('opening the laboratory isolation gate reveals the lift on the survey before the upstairs maintenance hall',()=>{
    const snap=new GameWorld(maps).snapshot(), lab=maps.r01_lab, view=views[lab.id];
    const lift=lab.spawns.lift_lower_cabin, upstairs=lab.spawns.lift_upper_cabin;
    const cable=lab.objects.find(object=>object.id==='chapter.r01.hazard');
    const terrainAt=(survey,point)=>survey.terrain.some(group=>group.rects.some(r=>inside(r,point.x,point.y)));
    const hasLift=survey=>survey.markers.some(mark=>mark.id==='chapter.r01.collapse');
    const closed=buildRegionSurvey(lab,snap,view);
    assert.equal(terrainAt(closed,cable),true);
    assert.equal(terrainAt(closed,lift),false);
    assert.equal(hasLift(closed),false);

    const flags={...snap.flags,R01_TOOLBAG:true,R01_ALARM:true,R01_BULKHEAD:true};
    const gateOpen=buildRegionSurvey(lab,{...snap,flags},view);
    assert.equal(terrainAt(gateOpen,lift),true);
    assert.equal(hasLift(gateOpen),true);
    assert.equal(terrainAt(gateOpen,upstairs),false);
    const arrived=buildRegionSurvey(lab,{...snap,flags:{...flags,R01_FALL:true}},view);
    assert.equal(terrainAt(arrived,upstairs),true);
});
test('unrevealed rooms, vehicle and destinations remain concealed, and local town exits show their actual trigger point',()=>{
    const snap=new GameWorld(maps).snapshot(), lab=maps.r01_lab;
    const closed=buildRegionSurvey(lab,snap,views[lab.id]);
    const room=lab.spawns.tank;
    assert.ok(!closed.terrain.some(g=>g.rects.some(r=>inside(r,room.x,room.y))));
    assert.ok(!closed.markers.some(m=>m.role==='vehicle' || m.name==='备用供电'));
    const opened=buildRegionSurvey(lab,{...snap,flags:{...snap.flags,R01_FALL:true,R01_FIRST_TANK:true}},views[lab.id]);
    assert.ok(opened.terrain.some(g=>g.rects.some(r=>inside(r,room.x,room.y))));
    assert.ok(opened.markers.some(m=>m.name==='备用供电'));
    const factory=maps.r01_factory;
    const deck=buildRegionSurvey(factory,{...snap,flags:{...snap.flags,R01_FACTORY_OPEN:true}},views[factory.id]);
    for (const [map,s,x,y] of [[lab,opened,23,12],[factory,deck,16,8]]) {
        assert.equal(map.drive[y*map.width+x],1);
        const color=s.terrain.find(g=>g.rects.some(r=>inside(r,x,y)))?.color;
        assert.equal(color,s.key.find(k=>k.name==='车行区').color,'a shared floor tile remains drivable beside a wall');
    }
    for(const id of ['r01_town','r01_pine','r01_dune']) {
        const map=maps[id], s=buildRegionSurvey(map,snap,views[id]);
        assert.ok(s.sites.some(m=>m.role==='exit' && m.x===map.portals[0].x && m.y===map.portals[0].y));
        assert.deepEqual(surveyWindow(s,s.sites[0]),s.bounds);
    }
});

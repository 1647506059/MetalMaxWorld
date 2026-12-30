// GIDs from r01_interiors/interior.tsj. The lift shares the existing factory atlas.
function addFactoryGarage({map:factory,view:floor}) {
    const id='r01_hidden_garage', flag='R01_PLANS';
    const lift=18*factory.width+29;
    const decor=floor.layers.find(l=>l.name==='Decor').data;
    if (!factory.walk[lift] || !factory.drive[lift] || decor[lift] ||
        !factory.objects.some(o=>o.id==='chapter.r01.plans' && o.flag===flag))
        throw Error('Factory lift or its release has moved');
    decor[lift]=73;
    (floor.decorUnlockFlags ??= {})[lift]=flag;
    Object.assign(factory.spawns,{
        from_garage:{x:29,y:17,facing:'north'},garage_west:{x:28,y:17,facing:'north'},
        garage_east:{x:30,y:17,facing:'north'},
    });
    factory.portals.push({id:'portal.r01.hidden_garage',x:29,y:18,targetMapId:id,
        targetSpawnId:'from_factory',alternateSpawnIds:['west','east'],returnSpawnId:'from_garage',
        unlockFlag:flag,requiresFlag:flag,animate:true});

    const width=15,height=11,size=width*height;
    const layers=['Ground','Roads','Structures','Decor','Occlusion'].map(name=>({name,data:Array(size).fill(0)}));
    const [ground,roads,walls,fixtures]=layers.map(l=>l.data);
    const walk=Array(size).fill(0);
    const layout=[
        '               ',
        ' +===========+ ',
        ' |...........| ',
        ' |C..:...:..M| ',
        ' |C..:...:..T| ',
        ' |...:...:...| ',
        ' |...........| ',
        ' |M...ggg...C| ',
        ' |...........| ',
        ' +-----L-----+ ',
        '               ',
    ];
    const north=[2,23,25,24,23,85,86,85,87,85,25,23,4];
    const machinery={C:96,M:38,T:61};
    for (const [y,line] of layout.entries()) for (const [x,cell] of [...line].entries()) {
        const i=y*width+x;
        ground[i]=1;
        if (cell===' ') continue;
        if (y===1) walls[i]=north[x-1];
        else if (cell==='|') walls[i]=x===1 ? 6 : 8;
        else if (cell==='+') walls[i]=x===1 ? 20 : 21;
        else if (cell==='-') walls[i]=x===6 ? 19 : x===8 ? 17 : 18;
        else if (machinery[cell]) walls[i]=machinery[cell];
        else {
            ground[i]=(x+y*3)%7===0 ? 15 : 9;
            walk[i]=1;
            if (cell===':') roads[i]=40;
            if (cell==='g') roads[i]=40;
            if (cell==='L') fixtures[i]=73;
        }
    }
    const map={id,title:'城北工厂·地下车库',sceneKey:factory.sceneKey,contentVersion:factory.contentVersion,
        width,height,tileSize:factory.tileSize,vehicleFootprint:1,walk,drive:walk.slice(),
        gates:[],concealedAreas:[],objects:[],encounterZones:[],
        spawns:{from_factory:{x:7,y:8,facing:'north'},west:{x:6,y:8,facing:'north'},east:{x:8,y:8,facing:'north'}},
        portals:[{id:'portal.r01.garage_return',x:7,y:9,targetMapId:factory.id,targetSpawnId:'from_garage',
            alternateSpawnIds:['garage_west','garage_east'],returnSpawnId:'from_factory',animate:true}]};
    return {map,view:{width,height,originX:0,originY:0,atlas:floor.atlas,firstGid:floor.firstGid,layers}};
}

module.exports={addFactoryGarage};

import type { GameApplication } from '../../application/GameApplication';
import { findRoute } from '../../application/Navigation';
import { portalAt } from '../../content/definitions/MapDefinition';
import type { Facing, MapRegistry, Point } from '../../content/definitions/MapDefinition';
import { HUNTER_RECYCLER } from '../../simulation/HunterStart';
import { HERO } from '../../simulation/contracts/Contracts';
import type { PlayerCommand } from '../../simulation/contracts/Contracts';
import { gridStepSeconds, MAP_MOVE_REPEAT_SECONDS } from '../shared/MapScale';

export type FieldRouteKind = 'home' | 'encounter' | 'recycler';

const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Assisted movement shares the game's scene transitions, encounter rolls and command validation. */
export class FieldRoute {
    private generation = 0;
    status = '';

    constructor(private readonly refresh: () => void) {}

    cancel(): boolean {
        if (!this.status) return false;
        this.generation++;
        this.status = '';
        this.refresh();
        return true;
    }

    async run(kind: FieldRouteKind, app: GameApplication, maps: MapRegistry, paused: () => boolean): Promise<void> {
        const token = ++this.generation;
        this.status = kind === 'home' ? '正在沿路回家补给…' : kind === 'recycler' ? '正在沿旧路前往北岸…' : '正在出镇搜索敌人…';
        this.refresh();
        const active = () => token === this.generation && !app.snapshot.battle;
        const location = () => maps[app.snapshot.map.mapId];
        const hero = () => app.snapshot.ecs.entities.find(e => e.components.identity?.persistentId === HERO)!.components;
        const send = async (command: PlayerCommand): Promise<boolean> => {
            while (active() && paused()) await wait(60);
            if (!active()) return false;
            const result = await app.sendWhenReady(command, active);
            if (!active()) return false;
            if (!result.ok) throw new Error(result.error || '行进受阻。');
            if (result.snapshot.pending && !await app.completeSceneTransition())
                throw new Error(app.currentUpdate.scene.lastError || '未能进入下一张地图。');
            return active();
        };
        const travelDelay = () => app.snapshot.flags.R01_HUNTER_START
            ? gridStepSeconds(hero().driver!.mode === 'drive') : MAP_MOVE_REPEAT_SECONDS;
        const travel = async (goal: (point: Point) => boolean): Promise<boolean> => {
            if (!active()) return false;
            const map = location(), actor = hero();
            const path = findRoute(map,actor.position!,goal,actor.driver!.mode,app.snapshot.flags);
            for (const direction of path) {
                if (!await send({type:'Move',direction})) return false;
                if (location() !== map) return true;
                await wait(travelDelay() * 1000);
            }
            return active();
        };
        const exitRoom = () => travel(point => !!portalAt(location(),point));
        // A doorway or a counter's service area can be several steps from the person.
        const approach = async (person: Point, stop?: Point): Promise<boolean> => {
            const map = location();
            const arrived = await travel(p => stop ? samePoint(p,stop) : Math.abs(p.x-person.x)+Math.abs(p.y-person.y) === 1);
            if (!arrived || location() !== map) return false;
            const here = hero().position!;
            const direction: Facing = here.x < person.x ? 'east' : here.x > person.x ? 'west'
                : here.y < person.y ? 'south' : 'north';
            return here.facing === direction || send({type:'Face',direction});
        };
        const enterMap = (destination: string): Promise<boolean> => {
            const map = location();
            const doorway = map.portals.find(portal => portal.targetMapId === destination);
            if (!doorway) throw new Error('找不到通往目的地的出入口。');
            return travel(point => portalAt(map,point) === doorway);
        };

        try {
            if (kind === 'home') {
                const home = maps.r01_town_room_father, town = maps.r01_town;
                if (!home || !town) throw new Error('当前地图没有父亲修理铺。');
                if (location().id === 'r01_world') {
                    if (!app.snapshot.flags.R01_FATHER_NEWS) throw new Error('先向旧路上的回收工打听父亲的消息。');
                    if (!await enterMap(town.id)) return;
                }
                if (location().parentTownId === town.id && location() !== home && !await exitRoom()) return;
                if (location() === town) {
                    const doorway = town.portals.find(portal => portal.targetMapId === home.id);
                    if (!doorway) throw new Error('找不到修理铺入口。');
                    if (hero().driver!.mode === 'drive') {
                        const landing = town.spawns[doorway.returnSpawnId];
                        if (!await travel(p => samePoint(p,landing)) || !await send({type:'ChangeTravelMode',mode:'walk'})) return;
                    }
                    if (!await travel(p => portalAt(town,p) === doorway)) return;
                }
                if (location() !== home) return;
                const father = home.objects.find(object => object.id === 'facility.r01.father');
                if (!father) throw new Error('父亲暂时不在修理铺。');
                if (hero().driver!.mode === 'drive' && !await send({type:'ChangeTravelMode',mode:'walk'})) return;
                if (await approach(father.resident ?? father)) await send({type:'Interact',objectId:father.id});
            } else {
                if (!app.snapshot.flags.R01_HOME) throw new Error('请先回家，在父亲修理铺报平安。');
                if (location().parentTownId === 'r01_town' && !await exitRoom()) return;
                if (location().id === 'r01_town' && !await enterMap('r01_world')) return;
                if (kind === 'recycler') {
                    if (location().id !== 'r01_world') return;
                    const post = location().objects.find(o=>o.id===HUNTER_RECYCLER)?.resident;
                    if (!post) throw new Error('找不到回收工的站位。');
                    await approach(post,{x:post.x+1,y:post.y});
                    return;
                }
                if (location().id !== 'r01_world' || !await travel(p => samePoint(p,{x:70,y:42}))) return;
                for (let i = 0; i < 160 && active(); i++) {
                    if (!await send({type:'Move',direction:i%2 ? 'west' : 'east'})) return;
                    await wait(travelDelay() * 1000);
                }
                if (active()) throw new Error('这一带暂时没有发现敌人。');
            }
        } catch (error) {
            if (active()) throw error;
        } finally {
            if (token === this.generation) this.cancel();
        }
    }
}

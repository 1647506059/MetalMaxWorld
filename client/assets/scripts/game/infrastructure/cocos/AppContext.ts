import type { GameApplication } from '../../application/GameApplication';

/** Engine-owned references and view preferences. */
export const AppContext: { application: GameApplication | null; collisionDebug: boolean } = {
    application: null, collisionDebug: false,
};

import type { GameApplication } from '../../application/GameApplication';

/** Engine-owned reference only. Never imported by application or simulation. */
export const AppContext: { application: GameApplication | null } = { application: null };

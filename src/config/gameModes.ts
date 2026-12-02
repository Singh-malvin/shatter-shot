/**
 * Game Mode definitions for Shatter Shot (Phase 5).
 *
 * All three modes run 100% locally in the browser on GitHub Pages with AI bots,
 * and share the exact same scoring rules as the Phase 6 multiplayer server.
 */

export type GameModeId = 'practice' | 'ffa' | 'tdm';
export type TeamId = 'glass' | 'plastic' | 'none';

export interface GameModeConfig {
  id: GameModeId;
  name: string;
  shortLabel: string;
  description: string;
  /** Shatters needed to win the match (`null` for endless practice). */
  scoreLimit: number | null;
  /** Number of AI bots spawned alongside the local player. */
  botCount: number;
  teamBased: boolean;
}

export const TEAM_STYLES: Record<Exclude<TeamId, 'none'>, { name: string; color: string; badgeBg: string }> = {
  glass: {
    name: 'TEAM GLASS',
    color: '#2ec4b6',
    badgeBg: 'rgba(46, 196, 182, 0.22)',
  },
  plastic: {
    name: 'TEAM PLASTIC',
    color: '#ff6b35',
    badgeBg: 'rgba(255, 107, 53, 0.24)',
  },
};

export const GAME_MODE_ORDER: GameModeId[] = ['practice', 'ffa', 'tdm'];

export const GAME_MODES: Record<GameModeId, GameModeConfig> = {
  practice: {
    id: 'practice',
    name: 'Bot Practice',
    shortLabel: 'Practice',
    description: 'Endless warm-up against all 6 bottle types across Village Square.',
    scoreLimit: null,
    botCount: 6,
    teamBased: false,
  },
  ffa: {
    id: 'ffa',
    name: 'Free-for-All',
    shortLabel: 'FFA (25)',
    description: 'Every bottle for itself! 8 combatants — first to 25 shatters wins.',
    scoreLimit: 25,
    botCount: 7,
    teamBased: false,
  },
  tdm: {
    id: 'tdm',
    name: 'Team Deathmatch',
    shortLabel: 'TDM (25)',
    description: '4v4 Glass vs Plastic (colour-coded) — first team to 25 shatters wins.',
    scoreLimit: 25,
    botCount: 7,
    teamBased: true,
  },
};

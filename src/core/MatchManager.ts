/**
 * Match Manager: tracks scores, team totals, Tab scoreboard rows, match timer,
 * win condition (first to 25 shatters in FFA/TDM), and slow-motion final shatter.
 */

import { CharacterId } from '../config/characters';
import { GAME_MODES, GameModeConfig, GameModeId, TeamId, TEAM_STYLES } from '../config/gameModes';

export interface CombatantStats {
  id: string;
  name: string;
  characterId: CharacterId;
  team: TeamId;
  isPlayer: boolean;
  shatters: number;
  deaths: number;
  capShots: number;
}

export interface MatchSnapshot {
  mode: GameModeConfig;
  elapsedSeconds: number;
  glassScore: number;
  plasticScore: number;
  leaderName: string;
  leaderScore: number;
  playerScore: number;
  isFinished: boolean;
  winnerHeadline: string;
  winnerSubtitle: string;
  rows: CombatantStats[];
}

export class MatchManager {
  private mode: GameModeConfig;
  private readonly combatants = new Map<string, CombatantStats>();
  private glassScore = 0;
  private plasticScore = 0;
  private elapsedSeconds = 0;
  private finished = false;
  private winnerHeadline = '';
  private winnerSubtitle = '';
  private slowMoTimer = 0;

  public onMatchFinished?: (snapshot: MatchSnapshot) => void;

  constructor(modeId: GameModeId) {
    this.mode = GAME_MODES[modeId];
  }

  public reset(modeId: GameModeId): void {
    this.mode = GAME_MODES[modeId];
    this.combatants.clear();
    this.glassScore = 0;
    this.plasticScore = 0;
    this.elapsedSeconds = 0;
    this.finished = false;
    this.winnerHeadline = '';
    this.winnerSubtitle = '';
    this.slowMoTimer = 0;
  }

  public getMode(): GameModeConfig {
    return this.mode;
  }

  public registerCombatant(
    id: string,
    name: string,
    characterId: CharacterId,
    team: TeamId,
    isPlayer: boolean
  ): void {
    this.combatants.set(id, {
      id,
      name,
      characterId,
      team,
      isPlayer,
      shatters: 0,
      deaths: 0,
      capShots: 0,
    });
  }

  public updateCharacter(id: string, characterId: CharacterId): void {
    const c = this.combatants.get(id);
    if (c) c.characterId = characterId;
  }

  /**
   * Records a shatter elimination and checks FFA / TDM 25-shatter victory conditions.
   * Returns `true` if this shatter just ended the match (triggers slow-motion final kill!).
   */
  public recordShatter(attackerId: string | null, victimId: string, isCapShot: boolean): boolean {
    if (this.finished) return false;

    const victim = this.combatants.get(victimId);
    if (victim) victim.deaths++;

    const attacker = attackerId ? this.combatants.get(attackerId) : undefined;
    if (attacker && attacker.id !== victimId) {
      attacker.shatters++;
      if (isCapShot) attacker.capShots++;

      if (this.mode.teamBased) {
        if (attacker.team === 'glass') this.glassScore++;
        else if (attacker.team === 'plastic') this.plasticScore++;
      }

      // Check victory condition (25 shatters in FFA / TDM)
      if (this.mode.scoreLimit !== null) {
        if (this.mode.teamBased) {
          if (this.glassScore >= this.mode.scoreLimit) {
            this.finishMatch(
              `${TEAM_STYLES.glass.name} WINS!`,
              `Final Score: Glass ${this.glassScore} — ${this.plasticScore} Plastic · Final shatter by ${attacker.name}`
            );
            return true;
          }
          if (this.plasticScore >= this.mode.scoreLimit) {
            this.finishMatch(
              `${TEAM_STYLES.plastic.name} WINS!`,
              `Final Score: Glass ${this.glassScore} — ${this.plasticScore} Plastic · Final shatter by ${attacker.name}`
            );
            return true;
          }
        } else if (attacker.shatters >= this.mode.scoreLimit) {
          this.finishMatch(
            attacker.isPlayer ? 'VICTORY! YOU RULE THE VILLAGE!' : `${attacker.name.toUpperCase()} WINS!`,
            `Reached ${attacker.shatters} shatters${isCapShot ? ' with a Cap Shot finish!' : '!'}`
          );
          return true;
        }
      }
    }

    return false;
  }

  private finishMatch(headline: string, subtitle: string): void {
    this.finished = true;
    this.winnerHeadline = headline;
    this.winnerSubtitle = subtitle;
    this.slowMoTimer = 1.9; // Dramatic 1.9s slow-motion final kill!
    this.onMatchFinished?.(this.getSnapshot());
  }

  /** Updates match clock and returns the active timeScale (`0.22` during final shatter slow-mo). */
  public update(realDt: number): number {
    if (!this.finished) {
      this.elapsedSeconds += realDt;
      return 1.0;
    }
    if (this.slowMoTimer > 0) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - realDt);
      return 0.22;
    }
    return 1.0;
  }

  public isSlowMotion(): boolean {
    return this.slowMoTimer > 0;
  }

  public isFinished(): boolean {
    return this.finished;
  }

  public getSnapshot(): MatchSnapshot {
    const rows = Array.from(this.combatants.values()).sort((a, b) => {
      if (b.shatters !== a.shatters) return b.shatters - a.shatters;
      if (a.deaths !== b.deaths) return a.deaths - b.deaths;
      return a.name.localeCompare(b.name);
    });

    const leader = rows[0];
    const player = rows.find((r) => r.isPlayer);

    return {
      mode: this.mode,
      elapsedSeconds: this.elapsedSeconds,
      glassScore: this.glassScore,
      plasticScore: this.plasticScore,
      leaderName: leader?.name ?? 'You',
      leaderScore: leader?.shatters ?? 0,
      playerScore: player?.shatters ?? 0,
      isFinished: this.finished,
      winnerHeadline: this.winnerHeadline,
      winnerSubtitle: this.winnerSubtitle,
      rows,
    };
  }
}

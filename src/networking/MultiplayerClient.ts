/**
 * Socket.IO Multiplayer Client for Shatter Shot (Phase 6).
 *
 * Connects to the authoritative Node.js server in `/server` when a server URL
 * is configured (via `VITE_SERVER_URL`, `?server=...`, or the in-game Online panel),
 * while keeping GitHub Pages offline Bot Practice / FFA / TDM 100% functional without a server.
 */

import { io, Socket } from 'socket.io-client';
import { CharacterId } from '../config/characters';
import { GameModeId, TeamId } from '../config/gameModes';

export interface NetVec3 {
  x: number;
  y: number;
  z: number;
}

export interface NetPlayerState {
  id: string;
  name: string;
  characterId: CharacterId;
  team: TeamId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cracks: number;
  alive: boolean;
  shieldCharges: number;
  shatters: number;
  deaths: number;
  capShots: number;
}

export interface WorldSnapshot {
  roomId: string;
  mode: 'ffa' | 'tdm';
  elapsedSeconds: number;
  glassScore: number;
  plasticScore: number;
  finished: boolean;
  winnerHeadline: string;
  winnerSubtitle: string;
  players: NetPlayerState[];
}

export interface NetHitEvent {
  attackerId: string;
  attackerName: string;
  victimId: string;
  victimName: string;
  appliedCracks: number;
  totalCracks: number;
  crackLimit: number;
  isCapShot: boolean;
  shattered: boolean;
}

export interface NetShatterEvent {
  attackerId: string;
  attackerName: string;
  victimId: string;
  victimName: string;
  isCapShot: boolean;
  pos: NetVec3;
  liquidColor: string;
  shotDir: NetVec3;
}

export interface NetTracerEvent {
  shooterId: string;
  start: NetVec3;
  end: NetVec3;
  color: string;
  isUncork: boolean;
}

export interface JoinAck {
  ok: boolean;
  playerId: string;
  roomId: string;
  team: TeamId;
  spawn: { x: number; y: number; z: number; yaw: number };
}

export class MultiplayerClient {
  private socket: Socket | null = null;
  private pingTimer: number | null = null;
  public localPlayerId: string | null = null;
  public pingMs = 0;
  public connected = false;

  public onWorldSnapshot?: (snapshot: WorldSnapshot) => void;
  public onTracer?: (evt: NetTracerEvent) => void;
  public onHit?: (evt: NetHitEvent) => void;
  public onShatter?: (evt: NetShatterEvent) => void;
  public onShieldBlock?: (evt: { victimId: string; remainingCharges: number }) => void;
  public onRespawn?: (spawn: { x: number; y: number; z: number; yaw: number }) => void;
  public onConnectionChange?: (connected: boolean, message: string) => void;

  public async connect(
    serverUrl: string,
    playerName: string,
    characterId: CharacterId,
    mode: GameModeId
  ): Promise<JoinAck> {
    this.disconnect();

    const cleanMode: 'ffa' | 'tdm' = mode === 'ffa' ? 'ffa' : 'tdm';

    return new Promise<JoinAck>((resolve, reject) => {
      const socket = io(serverUrl, {
        transports: ['websocket', 'polling'],
        timeout: 6000,
        reconnectionAttempts: 2,
      });
      this.socket = socket;

      const failTimeout = window.setTimeout(() => {
        this.disconnect();
        reject(new Error(`Timed out connecting to ${serverUrl}`));
      }, 6500);

      socket.on('connect', () => {
        socket.emit(
          'room:join',
          { name: playerName, characterId, mode: cleanMode },
          (ack: JoinAck) => {
            window.clearTimeout(failTimeout);
            if (!ack?.ok) {
              this.disconnect();
              reject(new Error('Server rejected room join'));
              return;
            }
            this.connected = true;
            this.localPlayerId = ack.playerId;
            this.startPingLoop();
            this.onConnectionChange?.(true, `Connected to ${serverUrl}`);
            resolve(ack);
          }
        );
      });

      socket.on('connect_error', (err) => {
        window.clearTimeout(failTimeout);
        this.disconnect();
        reject(new Error(`Could not connect to server: ${err.message}`));
      });

      socket.on('disconnect', () => {
        const wasConnected = this.connected;
        this.connected = false;
        this.localPlayerId = null;
        this.stopPingLoop();
        if (wasConnected) {
          this.onConnectionChange?.(false, 'Disconnected from server');
        }
      });

      socket.on('world:snapshot', (snap: WorldSnapshot) => this.onWorldSnapshot?.(snap));
      socket.on('combat:tracer', (evt: NetTracerEvent) => this.onTracer?.(evt));
      socket.on('combat:hit', (evt: NetHitEvent) => this.onHit?.(evt));
      socket.on('combat:shatter', (evt: NetShatterEvent) => this.onShatter?.(evt));
      socket.on('combat:shield_block', (evt: { victimId: string; remainingCharges: number }) =>
        this.onShieldBlock?.(evt)
      );
      socket.on('player:respawn', (sp: { x: number; y: number; z: number; yaw: number }) =>
        this.onRespawn?.(sp)
      );
    });
  }

  public sendPose(pos: NetVec3, yaw: number): void {
    if (!this.connected || !this.socket) return;
    this.socket.emit('player:state', { pos, yaw });
  }

  public sendCharacter(characterId: CharacterId): void {
    if (!this.connected || !this.socket) return;
    this.socket.emit('player:character', { characterId });
  }

  public sendFire(origin: NetVec3, direction: NetVec3, maxDistance: number, isUncork = false): void {
    if (!this.connected || !this.socket) return;
    this.socket.emit('combat:fire', { origin, direction, maxDistance, isUncork });
  }

  public sendAbility(abilityId: string): void {
    if (!this.connected || !this.socket) return;
    this.socket.emit('player:ability', { abilityId });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const doPing = () => {
      if (!this.connected || !this.socket) return;
      const sent = performance.now();
      this.socket.emit('net:ping', sent, (echoed: number) => {
        this.pingMs = Math.max(1, Math.round(performance.now() - echoed));
      });
    };
    doPing();
    this.pingTimer = window.setInterval(doPing, 2500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public disconnect(): void {
    this.stopPingLoop();
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.connected = false;
    this.localPlayerId = null;
    this.pingMs = 0;
  }
}

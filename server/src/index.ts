/**
 * Shatter Shot Authoritative Multiplayer Server Entrypoint.
 *
 * Exposes:
 *  - GET /health -> JSON health & active room stats (for Render / Fly.io health checks)
 *  - Socket.IO real-time WebSocket rooms (`ffa` & `tdm`) with server-authoritative combat
 */

import http from 'node:http';
import { Server } from 'socket.io';
import { CharacterId, GameModeId } from './characters.js';
import { FirePayload, MatchRoom } from './MatchRoom.js';

const PORT = Number(process.env.PORT ?? 2567);
const ALLOWED_ORIGIN = process.env.CORS_ORIGIN ?? '*';

const rooms = new Map<string, MatchRoom>();

const httpServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
  if (req.url === '/health' || req.url === '/') {
    const activePlayers = Array.from(rooms.values()).reduce((sum, r) => sum + r.getPlayerCount(), 0);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        service: 'shatter-shot-server',
        status: 'ok',
        rooms: rooms.size,
        players: activePlayers,
      })
    );
    return;
  }
  res.writeHead(404);
  res.end('Not found');
});

const io = new Server(httpServer, {
  cors: {
    origin: ALLOWED_ORIGIN,
    methods: ['GET', 'POST'],
  },
});

function getOrCreateRoom(mode: GameModeId): MatchRoom {
  const roomId = `village_${mode}`;
  let room = rooms.get(roomId);
  if (!room) {
    room = new MatchRoom(io, roomId, mode);
    rooms.set(roomId, room);
  }
  return room;
}

io.on('connection', (socket) => {
  let currentRoom: MatchRoom | null = null;

  socket.on(
    'room:join',
    (
      payload: { name?: string; characterId?: CharacterId; mode?: GameModeId },
      ack?: (resp: { ok: boolean; playerId: string; roomId: string; team: string; spawn: { x: number; y: number; z: number; yaw: number } }) => void
    ) => {
      if (currentRoom) {
        currentRoom.removePlayer(socket.id);
        socket.leave(currentRoom.roomId);
      }
      const mode: GameModeId = payload?.mode === 'ffa' ? 'ffa' : 'tdm';
      const room = getOrCreateRoom(mode);
      currentRoom = room;
      socket.join(room.roomId);

      const player = room.addPlayer(socket.id, payload?.name ?? 'Bottle', payload?.characterId ?? 'soda');
      ack?.({
        ok: true,
        playerId: player.id,
        roomId: room.roomId,
        team: player.team,
        spawn: { x: player.x, y: player.y, z: player.z, yaw: player.yaw },
      });
    }
  );

  socket.on('player:state', (payload: { pos: { x: number; y: number; z: number }; yaw: number }) => {
    if (!currentRoom || !payload?.pos) return;
    currentRoom.updatePose(socket.id, payload.pos, payload.yaw);
  });

  socket.on('player:character', (payload: { characterId: CharacterId }) => {
    if (!currentRoom || !payload?.characterId) return;
    currentRoom.setCharacter(socket.id, payload.characterId);
  });

  socket.on('combat:fire', (payload: FirePayload) => {
    if (!currentRoom || !payload?.origin || !payload?.direction) return;
    currentRoom.handleFire(socket.id, payload);
  });

  socket.on('player:ability', (payload: { abilityId: string }) => {
    if (!currentRoom || !payload?.abilityId) return;
    currentRoom.triggerAbility(socket.id, payload.abilityId);
  });

  socket.on('net:ping', (sentAt: number, ack?: (t: number) => void) => {
    ack?.(sentAt);
  });

  socket.on('disconnect', () => {
    if (currentRoom) {
      currentRoom.removePlayer(socket.id);
      if (currentRoom.getPlayerCount() === 0) {
        currentRoom.dispose();
        rooms.delete(currentRoom.roomId);
      }
      currentRoom = null;
    }
  });
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`[shatter-shot-server] Authoritative multiplayer server listening on port ${PORT}`);
});

import express from 'express';
import { createServer } from 'http';
import { Server as SocketIOServer } from 'socket.io';
import Matter from 'matter-js';
import { v4 as uuidv4 } from 'uuid';

const app = express();
const httpServer = createServer(app);
const io = new SocketIOServer(httpServer, { cors: { origin: '*' } });
app.use(express.static('public'));
const PORT = process.env.PORT || 3000;

// ---- Constants ----
const TICK_RATE = 60;
const SNAPSHOT_RATE = 40;
const WORLD_WIDTH = 1200;
const WORLD_HEIGHT = 700;
const PLAYER_RADIUS = 22;
const BALL_RADIUS = 16;
const PLAYER_FORCE = 0.0022;
const FRICTION_AIR = 0.12;
const KICK_RANGE = PLAYER_RADIUS + BALL_RADIUS + 9;
const KICK_IMPULSE = 0.04;

// ---- Room class ----
class Room {
  constructor(id) {
    this.id = id;
    this.Engine = Matter.Engine;
    this.World = Matter.World;
    this.Bodies = Matter.Bodies;
    this.Body = Matter.Body;
    this.Composite = Matter.Composite;

    this.engine = this.Engine.create({ gravity: { x: 0, y: 0 } });
    this.world = this.engine.world;

    // boundaries
    const thickness = 50;
    const walls = [
      this.Bodies.rectangle(WORLD_WIDTH/2, -thickness/2, WORLD_WIDTH, thickness, { isStatic: true }),
      this.Bodies.rectangle(WORLD_WIDTH/2, WORLD_HEIGHT+thickness/2, WORLD_WIDTH, thickness, { isStatic: true }),
      this.Bodies.rectangle(-thickness/2, WORLD_HEIGHT/2, thickness, WORLD_HEIGHT, { isStatic: true }),
      this.Bodies.rectangle(WORLD_WIDTH+thickness/2, WORLD_HEIGHT/2, thickness, WORLD_HEIGHT, { isStatic: true })
    ];
    this.World.add(this.world, walls);

    // goals
    const GOAL_WIDTH = 180;
    const GOAL_DEPTH = 30;
    this.leftGoal = this.Bodies.rectangle(0, WORLD_HEIGHT/2, GOAL_DEPTH, GOAL_WIDTH, { isSensor: true, isStatic: true, label: 'leftGoal' });
    this.rightGoal = this.Bodies.rectangle(WORLD_WIDTH, WORLD_HEIGHT/2, GOAL_DEPTH, GOAL_WIDTH, { isSensor: true, isStatic: true, label: 'rightGoal' });
    this.World.add(this.world, [this.leftGoal, this.rightGoal]);

    // ball
    this.ball = this.Bodies.circle(WORLD_WIDTH/2, WORLD_HEIGHT/2, BALL_RADIUS, {
      restitution: 0.92,
      frictionAir: 0.02,
      label: 'ball'
    });
    this.World.add(this.world, this.ball);

    this.players = new Map(); // id -> { body, input, team, score }
    this.scores = { left: 0, right: 0 };

    Matter.Events.on(this.engine, 'collisionStart', (e) => {
      for (const pair of e.pairs) {
        const labels = [pair.bodyA.label, pair.bodyB.label];
        if (labels.includes('ball') && labels.includes('leftGoal')) {
          this.scores.right += 1;
          this.resetBall('right');
          io.to(this.id).emit('score', this.scores);
        }
        if (labels.includes('ball') && labels.includes('rightGoal')) {
          this.scores.left += 1;
          this.resetBall('left');
          io.to(this.id).emit('score', this.scores);
        }
      }
    });

    // loop
    const fixedDt = 1000 / TICK_RATE;
    const snapshotInterval = 1000 / SNAPSHOT_RATE;
    this.lastTime = Date.now();
    this.snapshotAccumulator = 0;
    this.loop = setInterval(() => {
      const now = Date.now();
      const delta = now - this.lastTime;
      this.lastTime = now;

      // inputs
      for (const p of this.players.values()) {
        const force = { x: 0, y: 0 };
        if (p.input.up) force.y -= PLAYER_FORCE;
        if (p.input.down) force.y += PLAYER_FORCE;
        if (p.input.left) force.x -= PLAYER_FORCE;
        if (p.input.right) force.x += PLAYER_FORCE;
        if (force.x !== 0 || force.y !== 0) {
          this.Body.applyForce(p.body, p.body.position, force);
        }
        if (p.input.kick) {
  // kick if in range
  const dx = this.ball.position.x - p.body.position.x;
  const dy = this.ball.position.y - p.body.position.y;
  const dist2 = dx*dx + dy*dy;
  if (dist2 <= KICK_RANGE*KICK_RANGE) {
    const len = Math.sqrt(dist2) || 1;
    const ux = dx/len, uy = dy/len;
    this.Body.applyForce(this.ball, this.ball.position, { 
      x: ux*KICK_IMPULSE, 
      y: uy*KICK_IMPULSE 
    });
  }
  // ⚠ remove this line: p.input.kick = false;
}

      }

      // step physics
      this.Engine.update(this.engine, fixedDt);

      // snapshots
      this.snapshotAccumulator += delta;
      if (this.snapshotAccumulator >= snapshotInterval) {
        this.snapshotAccumulator = 0;
        const snapshot = {
  t: now,
  players: Array.from(this.players.entries()).map(([id, p]) => ({
    id, x: p.body.position.x, y: p.body.position.y, team: p.team, name: p.name
  })),
  ball: { x: this.ball.position.x, y: this.ball.position.y },
  score: this.scores
};

        io.to(this.id).emit('state', snapshot);
      }
    }, fixedDt);
  }

  addPlayer(pid, name='Anonymous') {
  const leftCount = [...this.players.values()].filter(p => p.team === 'left').length;
  const rightCount = [...this.players.values()].filter(p => p.team === 'right').length;
  const team = (leftCount <= rightCount) ? 'left' : 'right';
  const x = team === 'left' ? WORLD_WIDTH*0.25 : WORLD_WIDTH*0.75;
  const y = WORLD_HEIGHT/2 + (Math.random()*200 - 100);
  const body = this.Bodies.circle(x, y, PLAYER_RADIUS, {
    restitution: 0.8, frictionAir: FRICTION_AIR, label: 'player'
  });
  this.World.add(this.world, body);
  this.players.set(pid, { body, input: { up:false,down:false,left:false,right:false,kick:false }, team, score:0, name });
  return { team };
}


  removePlayer(pid) {
    const p = this.players.get(pid);
    if (p) {
      this.World.remove(this.world, p.body);
      this.players.delete(pid);
    }
  }

  resetBall(scoringTeam) {
    Matter.Body.setPosition(this.ball, { x: WORLD_WIDTH/2, y: WORLD_HEIGHT/2 });
    Matter.Body.setVelocity(this.ball, { x: 0, y: 0 });
    const dir = scoringTeam === 'left' ? 1 : -1;
    Matter.Body.applyForce(this.ball, this.ball.position, { x: 0.015*dir, y: 0 });
  }
}

const rooms = new Map();
function getRoom(id) {
  if (!rooms.has(id)) rooms.set(id, new Room(id));
  return rooms.get(id);
}

// ---- Sockets ----
io.on('connection', (socket) => {
  const pid = uuidv4();
  let roomId = 'lobby';
  let room = getRoom(roomId);

  socket.on('join', (data) => {
  roomId = (data && data.room) ? String(data.room) : 'lobby';
  const playerName = (data && data.name) ? String(data.name) : 'Anonymous';
  room = getRoom(roomId);
  socket.join(roomId);
  const { team } = room.addPlayer(pid, playerName);
  socket.emit('init', {
    id: pid,
    team,
    world: { width: WORLD_WIDTH, height: WORLD_HEIGHT },
    ball: { r: BALL_RADIUS },
    player: { r: PLAYER_RADIUS }
  });
});


  socket.on('input', (input) => {
    const r = rooms.get(roomId);
    if (!r) return;
    const p = r.players.get(pid);
    if (!p) return;
    p.input = {
      up: !!input.up,
      down: !!input.down,
      left: !!input.left,
      right: !!input.right,
      kick: !!input.kick
    };
  });

  socket.on('disconnect', () => {
    const r = rooms.get(roomId);
    if (r) r.removePlayer(pid);
  });
});

httpServer.listen(PORT, () => {
  console.log(`[haxball-advanced] listening on http://0.0.0.0:${PORT}`);
});
 
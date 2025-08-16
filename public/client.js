const socket = window.io();
const params = new URLSearchParams(window.location.search);
const roomId = params.get('room') || 'lobby';

const overlay = document.getElementById('overlay');
const startBtn = document.getElementById('startBtn');
const nameInput = document.getElementById('playerName');
const playerTexts = new Map();

startBtn.addEventListener('click', () => {
  const playerName = nameInput.value.trim() || 'Anonymous';
  overlay.style.display = 'none';
  document.getElementById('team').style.display = 'block';
  document.getElementById('room').style.display = 'block';
  document.getElementById('score').style.display = 'block';
  document.getElementById('hint').style.display = 'block';

  startGame(playerName);
});

function startGame(playerName) {
  let me = null;
  let worldW = 1200, worldH = 700;
  let playerR = 22, ballR = 16;
  let myTeam = 'left';
  document.getElementById('room').textContent = `Room: ${roomId}`;

  const now = () => performance.now();
  let lastSnapshot = null;
  let targetSnapshot = null;
  let snapshotTime = 0;
  const SNAPSHOT_MS = 1000/5;
  const LERP_DELAY = 1.01 * SNAPSHOT_MS;

  const renderState = {
    players: new Map(),
    ball: { x: worldW/2, y: worldH/2 },
    score: { left: 0, right: 0 }
  };

  // Send join with name
  socket.emit('join', { room: roomId, name: playerName });

  socket.on('init', (init) => {
    me = init.id;
    worldW = init.world.width;
    worldH = init.world.height;
    playerR = init.player.r;
    ballR = init.ball.r;
    myTeam = init.team;
    document.getElementById('team').textContent = `Team: ${myTeam}`;
    game.scale.resize(worldW, worldH);
    drawField(fieldGfx);
  });

  socket.on('score', (s) => {
    renderState.score = s;
    document.getElementById('score').textContent = `${s.left} : ${s.right}`;
  });

  socket.on('state', (s) => {
    lastSnapshot = targetSnapshot;
    targetSnapshot = s;
    snapshotTime = 0;
  });

const keys = { up:false, down:false, left:false, right:false };
let kickPending = false;

window.addEventListener('keydown', e => {
  if (e.repeat) return;

  switch(e.code){
    case 'KeyW': case 'ArrowUp': keys.up = true; break;
    case 'KeyS': case 'ArrowDown': keys.down = true; break;
    case 'KeyA': case 'ArrowLeft': keys.left = true; break;
    case 'KeyD': case 'ArrowRight': keys.right = true; break;
    case 'Space':
      if (!kickPending) kickPending = true; // mark kick once
      break;
  }
});

window.addEventListener('keyup', e => {
  switch(e.code){
    case 'KeyW': case 'ArrowUp': keys.up = false; break;
    case 'KeyS': case 'ArrowDown': keys.down = false; break;
    case 'KeyA': case 'ArrowLeft': keys.left = false; break;
    case 'KeyD': case 'ArrowRight': keys.right = false; break;
    case 'Space': /* do nothing, we reset after sending */ break;
  }
});

// Send input continuously
setInterval(() => {
  socket.emit('input', { ...keys, kick: kickPending });
  kickPending = false; // only send one kick per press
}, 1000/60); // 60 FPS


  const config = {  
    type: Phaser.CANVAS,
    width: worldW,
    height: worldH,
    backgroundColor: '#0b1020',
    parent: document.body,
    scene: { preload, create, update }
  };
  let game = new Phaser.Game(config);
  let gfx, fieldGfx;

  function preload(){}

  function create(){
    fieldGfx = this.add.graphics();
    drawField(fieldGfx);
    gfx = this.add.graphics();
  }

  function update(time, dt){
    if (lastSnapshot && targetSnapshot) {
      snapshotTime += dt;
      const t = Math.min(1, snapshotTime / LERP_DELAY);
      const currentPlayers = new Map();
      const indexById = (arr) => Object.fromEntries(arr.map(o => [o.id, o]));
      const a = indexById(lastSnapshot.players || []);
      const b = indexById(targetSnapshot.players || []);
      for (const id in b) {
        const pb = b[id], pa = a[id] || pb;
        const x = Phaser.Math.Linear(pa.x, pb.x, t);
        const y = Phaser.Math.Linear(pa.y, pb.y, t);
        currentPlayers.set(id, { id, x, y, team: pb.team, name: pb.name });
      }
      renderState.players = currentPlayers;

      const ba = lastSnapshot.ball || targetSnapshot.ball;
      const bb = targetSnapshot.ball;
      renderState.ball = { x: Phaser.Math.Linear(ba.x, bb.x, t), y: Phaser.Math.Linear(ba.y, bb.y, t) };
      renderState.score = targetSnapshot.score || renderState.score;
      document.getElementById('score').textContent = `${renderState.score.left} : ${renderState.score.right}`;
    }

    gfx.clear();
    gfx.fillStyle(0xffffff, 1);
    gfx.fillCircle(renderState.ball.x, renderState.ball.y, ballR);

    for (const [id, p] of renderState.players) {
    const color = (p.team === 'left') ? 0x3b82f6 : 0xef4444;
    gfx.fillStyle(color, 1);
    gfx.fillCircle(p.x, p.y, playerR);
    if (id === me) {
      gfx.lineStyle(2, 0xffffff, 1);
      gfx.strokeCircle(p.x, p.y, playerR + 4);
    }

    // create or update name text
    let text = playerTexts.get(id);
    if (!text) {
      text = game.scene.scenes[0].add.text(p.x, p.y - playerR - 20, p.name || 'Player', {
        font: '20px Arial', fill: '#ffffff'
      }).setOrigin(0.5);
      playerTexts.set(id, text);
    }
    text.setPosition(p.x, p.y - playerR - 20);

    for (const id of [...playerTexts.keys()]) {
    if (!renderState.players.has(id)) {
      playerTexts.get(id).destroy();
      playerTexts.delete(id);
    }
  }
  }
  }

  function drawField(g){
  g.clear();
  g.lineStyle(4, 0x1f2937, 1);
  g.strokeRect(0, 0, worldW, worldH);
  g.lineStyle(2, 0x334155, 1);
  g.beginPath(); g.moveTo(worldW/2, 0); g.lineTo(worldW/2, worldH); g.strokePath();
  g.lineStyle(2, 0x334155, 1); g.strokeCircle(worldW/2, worldH/2, 90);
  const GOAL_W = 180;
  g.lineStyle(3, 0x64748b, 1);
  g.strokeRect(0, (worldH-GOAL_W)/2, 20, GOAL_W);
  g.strokeRect(worldW-20, (worldH-GOAL_W)/2, 20, GOAL_W);
}
}

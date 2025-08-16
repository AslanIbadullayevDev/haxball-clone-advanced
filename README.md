# Haxball-like 2D Multiplayer (Rooms + Interpolation + Kick)

Features:
- **Rooms/Lobbies** via Socket.IO rooms. Join with `?room=alpha` (defaults to `lobby`).
- **Authoritative server physics** per-room with Matter.js.
- **Client interpolation** of snapshots for smooth movement.
- **Kick mechanic** (press **Space**) applies impulse to the ball if in range.
- Simple score detection, team auto-balance.

## Run
```bash
npm install
npm start
```
Open http://localhost:3000/?room=lobby in multiple tabs.

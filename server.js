const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const fs = require("fs");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const STATS_FILE = path.join(__dirname, "stats.json");

let users = {};
let sessions = {};
let stats = fs.existsSync(STATS_FILE)
  ? JSON.parse(fs.readFileSync(STATS_FILE))
  : {};

function saveStats() {
  fs.writeFileSync(STATS_FILE, JSON.stringify(stats, null, 2));
}

function makeDisplayName(name) {
  const base = name.trim() || "Player";
  const taken = Object.values(users).map(u => u.displayName);
  if (!taken.includes(base)) return base;

  let i = 2;
  while (taken.includes(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

function newStats(name) {
  if (!stats[name]) {
    stats[name] = {
      gamesPlayed: 0,
      wins: 0,
      losses: 0,
      shots: 0,
      hits: 0
    };
  }
}

function publicSessions() {
  return Object.values(sessions)
    .filter(s => s.status === "waiting")
    .map(s => ({
      id: s.id,
      host: s.players[0].name,
      gridSize: s.gridSize,
      ships: s.ships
    }));
}

function opponent(session, socketId) {
  return session.players.find(p => p.id !== socketId);
}

function allShipsSunk(board) {
  return board.ships.every(ship =>
    ship.cells.every(c => board.hits.includes(c))
  );
}

function createEmptyBoard(size) {
  return {
    size,
    ships: [],
    hits: [],
    misses: []
  };
}

io.on("connection", socket => {
  socket.on("join-app", rawName => {
    const displayName = makeDisplayName(rawName);
    users[socket.id] = { displayName };
    newStats(displayName);
    saveStats();

    socket.emit("joined", {
      name: displayName,
      stats: stats[displayName]
    });

    io.emit("sessions", publicSessions());
  });

  socket.on("create-session", config => {
    const user = users[socket.id];
    if (!user) return;

    const id = Math.random().toString(36).slice(2, 8).toUpperCase();

    sessions[id] = {
      id,
      status: "waiting",
      gridSize: Number(config.gridSize),
      ships: config.ships,
      players: [
        {
          id: socket.id,
          name: user.displayName,
          ready: false,
          board: createEmptyBoard(Number(config.gridSize))
        }
      ],
      turn: null
    };

    socket.join(id);
    socket.emit("session-created", sessions[id]);
    io.emit("sessions", publicSessions());
  });

  socket.on("join-session", sessionId => {
    const session = sessions[sessionId];
    const user = users[socket.id];

    if (!session || !user || session.status !== "waiting") return;
    if (session.players.length >= 2) return;

    session.players.push({
      id: socket.id,
      name: user.displayName,
      ready: false,
      board: createEmptyBoard(session.gridSize)
    });

    session.status = "placing";
    socket.join(sessionId);

    io.to(sessionId).emit("session-start", {
      id: session.id,
      gridSize: session.gridSize,
      ships: session.ships,
      players: session.players.map(p => ({
        id: p.id,
        name: p.name
      }))
    });

    io.emit("sessions", publicSessions());
  });

  socket.on("place-ships", ({ sessionId, ships }) => {
    const session = sessions[sessionId];
    if (!session) return;

    const player = session.players.find(p => p.id === socket.id);
    if (!player) return;

    player.board.ships = ships;
    player.ready = true;

    io.to(sessionId).emit("player-ready", player.name);

    if (session.players.every(p => p.ready)) {
      session.status = "playing";
      session.turn = session.players[0].id;

      io.to(sessionId).emit("game-started", {
        turn: session.turn,
        playerNames: session.players.map(p => ({
          id: p.id,
          name: p.name
        }))
      });
    }
  });

  socket.on("fire", ({ sessionId, cell }) => {
    const session = sessions[sessionId];
    if (!session || session.status !== "playing") return;
    if (session.turn !== socket.id) return;

    const attacker = session.players.find(p => p.id === socket.id);
    const defender = opponent(session, socket.id);
    if (!attacker || !defender) return;

    const board = defender.board;

    if (board.hits.includes(cell) || board.misses.includes(cell)) return;

    const isHit = board.ships.some(ship => ship.cells.includes(cell));

    stats[attacker.name].shots++;
    if (isHit) {
      board.hits.push(cell);
      stats[attacker.name].hits++;
    } else {
      board.misses.push(cell);
    }

    const won = allShipsSunk(board);

    io.to(sessionId).emit("shot-result", {
      attackerId: attacker.id,
      defenderId: defender.id,
      cell,
      hit: isHit,
      nextTurn: won ? null : defender.id
    });

    if (won) {
      session.status = "finished";

      stats[attacker.name].gamesPlayed++;
      stats[defender.name].gamesPlayed++;
      stats[attacker.name].wins++;
      stats[defender.name].losses++;
      saveStats();

      io.to(sessionId).emit("game-over", {
        winner: attacker.name,
        stats
      });

      delete sessions[sessionId];
      io.emit("sessions", publicSessions());
    } else {
      session.turn = defender.id;
      saveStats();
    }
  });

  socket.on("disconnect", () => {
    const user = users[socket.id];
    delete users[socket.id];

    for (const id in sessions) {
      const session = sessions[id];

      if (session.players.some(p => p.id === socket.id)) {
        io.to(id).emit("opponent-left");
        delete sessions[id];
      }
    }

    io.emit("sessions", publicSessions());
  });
});

server.listen(3000, () => {
  console.log("Battleship running on http://localhost:3000");
});
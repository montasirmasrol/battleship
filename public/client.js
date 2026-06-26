const socket = io();

let myName = "";
let sessionId = null;
let gridSize = 10;
let shipsConfig = [];
let placedShips = [];
let currentShipIndex = 0;
let horizontal = true;
let myTurn = false;
let mySocketId = null;

function $(id) {
  return document.getElementById(id);
}

function joinApp() {
  socket.emit("join-app", $("nameInput").value);
}

socket.on("joined", data => {
  myName = data.name;
  mySocketId = socket.id;

  $("login").classList.add("hidden");
  $("lobby").classList.remove("hidden");

  $("welcome").textContent = `Welcome, ${myName}`;
  updateStats(data.stats);
});

function updateStats(s) {
  $("stats").textContent =
    `Games: ${s.gamesPlayed} | Wins: ${s.wins} | Losses: ${s.losses} | Shots: ${s.shots} | Hits: ${s.hits}`;
}

function createSession() {
  const ships = $("shipsInput").value
    .split(",")
    .map(x => Number(x.trim()))
    .filter(Boolean);

  socket.emit("create-session", {
    gridSize: Number($("gridSize").value),
    ships
  });
}

socket.on("session-created", session => {
  sessionId = session.id;
  $("status").textContent = "Waiting for opponent...";
});

socket.on("sessions", sessions => {
  $("sessions").innerHTML = "";

  if (sessions.length === 0) {
    $("sessions").innerHTML = "<p>No open sessions yet.</p>";
    return;
  }

  sessions.forEach(s => {
    const div = document.createElement("div");
    div.className = "session";
    div.innerHTML = `
      <strong>${s.host}</strong>'s game<br>
      Grid: ${s.gridSize} × ${s.gridSize}<br>
      Ships: ${s.ships.join(", ")}<br>
      <button onclick="joinSession('${s.id}')">Join</button>
    `;
    $("sessions").appendChild(div);
  });
});

function joinSession(id) {
  socket.emit("join-session", id);
}

socket.on("session-start", data => {
  sessionId = data.id;
  gridSize = data.gridSize;
  shipsConfig = data.ships;
  placedShips = [];
  currentShipIndex = 0;

  $("lobby").classList.add("hidden");
  $("game").classList.remove("hidden");
  $("gameTitle").textContent = `Game ${sessionId}`;
  $("status").textContent = `Place ship of size ${shipsConfig[currentShipIndex]}`;

  renderBoards();
});

function renderBoards() {
  renderBoard("myBoard", true);
  renderBoard("enemyBoard", false);
}

function renderBoard(id, isMine) {
  const board = $(id);
  board.innerHTML = "";
  board.style.gridTemplateColumns = `repeat(${gridSize}, 34px)`;

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const cell = document.createElement("div");
      const code = `${r}-${c}`;

      cell.className = "cell";
      cell.dataset.cell = code;

      if (isMine) {
        if (placedShips.some(ship => ship.cells.includes(code))) {
          cell.classList.add("ship");
        }

        cell.onclick = () => placeShip(r, c);
      } else {
        cell.onclick = () => fire(code);
      }

      board.appendChild(cell);
    }
  }
}

function placeShip(row, col) {
  if (currentShipIndex >= shipsConfig.length) return;

  const size = shipsConfig[currentShipIndex];
  const cells = [];

  for (let i = 0; i < size; i++) {
    const r = horizontal ? row : row + i;
    const c = horizontal ? col + i : col;

    if (r >= gridSize || c >= gridSize) {
      alert("Ship goes outside the grid.");
      return;
    }

    cells.push(`${r}-${c}`);
  }

  const overlap = placedShips.some(ship =>
    ship.cells.some(cell => cells.includes(cell))
  );

  if (overlap) {
    alert("Ships cannot overlap.");
    return;
  }

  placedShips.push({ size, cells });
  currentShipIndex++;

  if (currentShipIndex < shipsConfig.length) {
    $("status").textContent = `Place ship of size ${shipsConfig[currentShipIndex]}`;
  } else {
    $("status").textContent = "All ships placed. Click Ready.";
  }

  renderBoards();
}

function rotateShip() {
  horizontal = !horizontal;
  $("status").textContent = horizontal
    ? "Direction: horizontal"
    : "Direction: vertical";
}

function submitShips() {
  if (currentShipIndex < shipsConfig.length) {
    alert("Place all ships first.");
    return;
  }

  socket.emit("place-ships", {
    sessionId,
    ships: placedShips
  });

  $("placementControls").classList.add("hidden");
  $("status").textContent = "Waiting for opponent to finish placement...";
}

socket.on("player-ready", name => {
  $("status").textContent = `${name} is ready.`;
});

socket.on("game-started", data => {
  myTurn = data.turn === socket.id;
  $("status").textContent = myTurn ? "Your turn!" : "Opponent's turn.";
});

function fire(cell) {
  if (!myTurn) return;
  socket.emit("fire", { sessionId, cell });
}

socket.on("shot-result", data => {
  const targetBoard =
    data.attackerId === socket.id ? $("enemyBoard") : $("myBoard");

  const cell = targetBoard.querySelector(`[data-cell="${data.cell}"]`);

  if (cell) {
    cell.classList.add(data.hit ? "hit" : "miss");
    cell.textContent = data.hit ? "🔥" : "•";
  }

  myTurn = data.nextTurn === socket.id;

  $("status").textContent = data.hit
    ? myTurn ? "Hit! Your turn continues? No, now your turn status updated." : "Hit!"
    : myTurn ? "Your turn!" : "Opponent's turn.";
});

socket.on("game-over", data => {
  $("status").textContent = `Game over! Winner: ${data.winner}`;
  alert(`Winner: ${data.winner}`);
});

socket.on("opponent-left", () => {
  alert("Opponent left the game.");
  location.reload();
});
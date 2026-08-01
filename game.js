// ---- Config ----
const DIFFICULTIES = {
  "8x2": { cols: 8, rows: 2 },
  "10x3": { cols: 10, rows: 3 },
  "14x4": { cols: 14, rows: 4 },
  "16x5": { cols: 16, rows: 5 },
  "20x5": { cols: 20, rows: 5 },
};

// Pool of card face images to draw pairs from. Needs at least 50 entries to cover
// the 10x10 board (100 cards = 50 pairs). Drop your files in client/images/cards/
// named image1 through image50 — .png or .jpg both work, the game tries .png
// first and falls back to .jpg automatically if that file isn't found.
const SYMBOL_POOL = Array.from(
  { length: 50 },
  (_, i) => `images/cards/image${i + 1}`
);

// ---- Status messages ----
const FLIP_MESSAGES = ["Don't resist!", "Forget everything!", "Sink to Momo.", "$ink,$ubmit,$urrender"];
const MATCH_MESSAGES = ["Lose focus", "Just Goon", "Momo controls your body", "You're just a Drone.You don't need to think"];
const MISMATCH_MESSAGES = ["Good boy fail", "Continue this endless loop!", "Momo is watching", "You're just a Drone"];

let statusTimeout = null;

function showStatus(messageList, variant = "default") {
  clearTimeout(statusTimeout);
  [statusMessageLeftEl, statusMessageRightEl].forEach((el) => {
    if (!el) return;
    el.textContent = randomFrom(messageList); // picked separately per side, so left and right can differ
    el.classList.toggle("mismatch-msg", variant === "mismatch");
    el.classList.add("visible");
  });
  statusTimeout = setTimeout(() => {
    [statusMessageLeftEl, statusMessageRightEl].forEach((el) => {
      if (el) el.classList.remove("visible");
    });
  }, 1400);
}

function randomFrom(list) {
  return list[Math.floor(Math.random() * list.length)];
}

// ---- Sound ----
const Sound = {
  muted: false,
  files: {
    flip: new Audio("audio/DROP.mp3"),
    match: new Audio("audio/snap echo.mp3"),
    mismatch: new Audio("audio/send.mp3"),
    win: new Audio("audio/ATM.mp3"),
  },

  play(name) {
    if (this.muted) return;
    const original = this.files[name];
    if (!original) return;
    // Clone it so overlapping plays (e.g. rapid flips) don't cut each other off.
    const clip = original.cloneNode();
    clip.play().catch(() => {}); // ignore errors from browsers blocking autoplay before first click
  },

  flip() {
    this.play("flip");
  },
  match() {
    this.play("match");
  },
  mismatch() {
    this.play("mismatch");
  },
  win() {
    this.play("win");
  },
};

// Sizes cards so the whole board fits on screen without scrolling. Instead of a
// fixed rows/cols shape per difficulty, this tries every whole-number grid shape
// that fits the card count (e.g. 100 cards could be 10x10, 20x5, 25x4, 50x2...)
// and picks whichever one leaves the least empty space for the current window.
const CARD_ASPECT = 4 / 3; // height = width * 4/3, matches the padding-top: 133.33% card shape

function getGapForCols(cols) {
  return cols <= 8 ? 12 : cols <= 12 ? 10 : cols <= 16 ? 8 : 6;
}

function fitBoardToScreen(cols, rows, gap) {
  const appEl = document.querySelector(".app");
  const controlsEl = document.querySelector(".controls");

  const availableWidth = appEl.clientWidth;
  const boardTop = boardEl.getBoundingClientRect().top;
  const controlsHeight = controlsEl ? controlsEl.offsetHeight : 0;
  const buffer = 12; // breathing room so edges don't touch
  const availableHeight = window.innerHeight - boardTop - controlsHeight - buffer;

  const widthPerCard = (availableWidth - gap * (cols - 1)) / cols;
  const heightPerCard = (availableHeight - gap * (rows - 1)) / rows;
  const cardSizeFromHeight = heightPerCard / CARD_ASPECT;

  const cardSize = Math.floor(Math.max(36, Math.min(widthPerCard, cardSizeFromHeight)));

  boardEl.style.gridTemplateColumns = `repeat(${cols}, ${cardSize}px)`;
}

function refitBoard() {
  if (!state.cols || !state.rows) return;
  fitBoardToScreen(state.cols, state.rows, getGapForCols(state.cols));
}

window.addEventListener("resize", refitBoard);
window.addEventListener("load", refitBoard);

// VS Code's preview panel (and other embedded webviews) can change size without
// firing a normal window "resize" event — ResizeObserver catches those too.
if (window.ResizeObserver) {
  const resizeObserver = new ResizeObserver(() => refitBoard());
  resizeObserver.observe(document.body);
}

// ---- State ----
let state = {
  cols: 4,
  rows: 4,
  deck: [],        // array of {id, symbol, flipped, matched}
  firstPick: null,
  secondPick: null,
  lock: false,      // true while checking a mismatch / animating
  moves: 0,
  matches: 0,
  totalPairs: 8,
  startTime: null,
  timerInterval: null,
};

// ---- DOM refs ----
const boardEl = document.getElementById("board");
const timerEl = document.getElementById("timer");
const movesEl = document.getElementById("moves");
const statusMessageLeftEl = document.getElementById("statusMessageLeft");
const statusMessageRightEl = document.getElementById("statusMessageRight");
const difficultySelect = document.getElementById("difficulty");
const restartBtn = document.getElementById("restartBtn");
const winOverlay = document.getElementById("winOverlay");
const winStats = document.getElementById("winStats");
const playAgainBtn = document.getElementById("playAgainBtn");

// ---- Setup ----
function buildDeck(totalCards) {
  const pairCount = totalCards / 2;
  const symbols = SYMBOL_POOL.slice(0, pairCount);
  const deck = [...symbols, ...symbols].map((symbol, i) => ({
    id: i,
    symbol,
    flipped: false,
    matched: false,
  }));
  // Shuffle (Fisher-Yates)
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

function startGame() {
  // Stop any timer from a previous game BEFORE we discard its state — otherwise
  // the old interval keeps running in the background with no way to reach it.
  clearInterval(state.timerInterval);

  const { cols, rows } = DIFFICULTIES[difficultySelect.value];
  const totalCards = cols * rows;
  state = {
    cols,
    rows,
    deck: buildDeck(totalCards),
    firstPick: null,
    secondPick: null,
    lock: false,
    moves: 0,
    matches: 0,
    mismatchCount: 0,
    flipCount: 0,
    totalPairs: totalCards / 2,
    startTime: null,
    timerInterval: null,
  };

  const gap = getGapForCols(cols);
  boardEl.style.gap = `${gap}px`;
  renderBoard();
  fitBoardToScreen(cols, rows, gap);
  updateStats();
  winOverlay.classList.add("hidden");
  timerEl.textContent = "0:00";
  clearTimeout(statusTimeout);
  [statusMessageLeftEl, statusMessageRightEl].forEach((el) => {
    if (el) el.classList.remove("visible");
  });
}

function startTimer() {
  clearInterval(state.timerInterval);
  state.timerInterval = setInterval(() => {
    if (state.startTime === null) return; // safety net in case this outlives its game
    const elapsed = Math.floor((Date.now() - state.startTime) / 1000);
    const mins = Math.floor(elapsed / 60);
    const secs = elapsed % 60;
    timerEl.textContent = `${mins}:${secs.toString().padStart(2, "0")}`;
  }, 250);
}

function stopTimer() {
  clearInterval(state.timerInterval);
}

// ---- Rendering ----
function renderBoard() {
  boardEl.innerHTML = "";
  state.deck.forEach((card) => {
    const cardEl = document.createElement("div");
    cardEl.className = "card";
    cardEl.dataset.id = card.id;

    cardEl.innerHTML = `
      <div class="card-inner">
        <div class="card-face card-back"></div>
        <div class="card-face card-face-front">
          <img src="${card.symbol}.png" alt="" draggable="false"
               onerror="this.onerror=null; this.src='${card.symbol}.jpg';" />
        </div>
      </div>
    `;

    cardEl.addEventListener("click", () => handleCardClick(card.id));
    boardEl.appendChild(cardEl);
  });
}

function updateStats() {
  movesEl.textContent = state.moves;
}

// ---- Game logic ----
function handleCardClick(id) {
  if (state.lock) return;
  const card = state.deck.find((c) => c.id === id);
  if (!card || card.flipped || card.matched) return;

  if (state.startTime === null) {
    state.startTime = Date.now();
    startTimer();
  }

  card.flipped = true;
  getCardEl(id).classList.add("flipped");

  if (state.firstPick === null) {
    state.flipCount += 1;
    // Sound plays on the very first flip, then only every 3rd one after that
    // (flips 1, 4, 7, 10...) so it doesn't get repetitive on longer games.
    // Only plays on the FIRST card of a turn — the second card's outcome
    // (match/mismatch) has its own sound, so this avoids the two overlapping.
    if (state.flipCount === 1 || (state.flipCount - 1) % 3 === 0) {
      Sound.flip();
    }
    state.firstPick = id;
    showStatus(FLIP_MESSAGES);
    return;
  }

  state.secondPick = id;
  state.moves += 1;
  updateStats();
  state.lock = true;

  const first = state.deck.find((c) => c.id === state.firstPick);
  const second = state.deck.find((c) => c.id === state.secondPick);

  if (first.symbol === second.symbol) {
    first.matched = true;
    second.matched = true;
    getCardEl(first.id).classList.add("matched");
    getCardEl(second.id).classList.add("matched");
    state.matches += 1;
    updateStats();
    resetPicks();

    if (state.matches === state.totalPairs) {
      finishGame();
    } else {
      Sound.match();
      showStatus(MATCH_MESSAGES);
    }
  } else {
    state.mismatchCount += 1;
    // Sound plays on the very first fail, then only every 3rd one after that
    // (fails 1, 4, 7, 10...) — same pattern as the flip sound.
    if (state.mismatchCount === 1 || (state.mismatchCount - 1) % 3 === 0) {
      Sound.mismatch();
    }
    showStatus(MISMATCH_MESSAGES, "mismatch");
    getCardEl(first.id).classList.add("mismatch");
    getCardEl(second.id).classList.add("mismatch");
    setTimeout(() => {
      first.flipped = false;
      second.flipped = false;
      getCardEl(first.id).classList.remove("flipped", "mismatch");
      getCardEl(second.id).classList.remove("flipped", "mismatch");
      resetPicks();
    }, 700);
  }
}

function resetPicks() {
  state.firstPick = null;
  state.secondPick = null;
  state.lock = false;
}

function getCardEl(id) {
  return boardEl.querySelector(`.card[data-id="${id}"]`);
}

function finishGame() {
  stopTimer();
  Sound.win();
  const elapsedSeconds = Math.floor((Date.now() - state.startTime) / 1000);
  const mins = Math.floor(elapsedSeconds / 60);
  const secs = elapsedSeconds % 60;
  const timeStr = `${mins}:${secs.toString().padStart(2, "0")}`;

  winStats.textContent = `Time: ${timeStr} · Moves: ${state.moves}`;
  winOverlay.classList.remove("hidden");

  // Phase 3 hook: this is where results get sent back to Discord.
  // For now it just logs — we'll wire this to the Embedded App SDK / bot backend later.
  reportResults({
    timeSeconds: elapsedSeconds,
    moves: state.moves,
    difficulty: difficultySelect.value,
  });
}

function reportResults(results) {
  console.log("Game finished:", results);
  // TODO (Phase 3): send `results` to the parent Discord client / backend here.
}

// ---- Events ----
restartBtn.addEventListener("click", startGame);
playAgainBtn.addEventListener("click", startGame);
difficultySelect.addEventListener("change", startGame);

// ---- Init ----
startGame();
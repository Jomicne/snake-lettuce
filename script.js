const canvas = document.querySelector("#game");
const context = canvas.getContext("2d");
const scoreElement = document.querySelector("#score");
const bestElement = document.querySelector("#best");
const levelElement = document.querySelector("#level");
const overlay = document.querySelector("#overlay");
const overlayText = document.querySelector("#overlayText");
const startButton = document.querySelector("#startButton");
const interludeButton = document.querySelector("#interludeButton");
const demoButton = document.querySelector("#demoButton");
const pauseButton = document.querySelector("#pauseButton");
const speedSelect = document.querySelector("#speedSelect");
const statusMessage = document.querySelector("#statusMessage");
const nameField = document.querySelector("#nameField");
const snakeNameInput = document.querySelector("#snakeNameInput");
const controlButtons = document.querySelectorAll("[data-direction]");

const tileCount = 24;
const tileSize = canvas.width / tileCount;
const firstBreakMinLength = 6;
const nextBreakMinGrowth = 6;
const nextBreakMaxGrowth = 13;
const slowestMovingObstacleStepTicks = 9;
const fastestMovingObstacleStepTicks = 2;
const obstacleSplitMinTicks = 18;
const obstacleSplitMaxTicks = 45;
const levelOneLettuceCount = 8;
const interludeFrameMs = 14;
const interludeLettuceCount = 480;
const immediateMoveCooldownMs = 45;
const starGuardBlockerCount = 5;
const goldStarCandidatePadding = 2;
const goldStarTopCandidateFraction = 0.35;
const demoLevel = 12;
const demoFrameMs = 52;
const demoMinDurationMs = 15000;
const demoLettuceCount = 14;
const replaySpeedMultiplier = 1.5;
const replayHistoryLimit = 8;
const startSnake = [
  { x: 10, y: 12 },
  { x: 9, y: 12 },
  { x: 8, y: 12 },
];

let snake;
let lettuces;
let goldStar;
let snakeHasCrown;
let collectedStarCount;
let level;
let direction;
let queuedDirection;
let score;
let bestScore = Number(localStorage.getItem("snakeBestScore") || 0);
let gameTimer;
let gameState = "ready";
let nextBreakLength;
let obstacleGroups;
let tickCount;
let statusTimer;
let snakeName = "Pinkie";
let interludeTimer;
let interludePath;
let interludeIndex;
let previewingInterlude = false;
let demoTimer;
let demoStartedAt;
let endingDemo = false;
let lastImmediateMoveAt = 0;
let currentReplayFrames = [];
let replayRounds = [];
let replayTimer;
let replayFrameIndex = 0;
let replayRestoreSnapshot = null;
let audioContext;

const directions = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

bestElement.textContent = bestScore;
resetGame();
draw();

function resetGame() {
  snake = startSnake.map((segment) => ({ ...segment }));
  direction = directions.right;
  queuedDirection = directions.right;
  score = 0;
  level = 1;
  snakeHasCrown = false;
  collectedStarCount = 0;
  levelElement.textContent = level;
  setupLevel();
}

function setupLevel() {
  snake = startSnake.map((segment) => ({ ...segment }));
  direction = directions.right;
  queuedDirection = directions.right;
  tickCount = 0;
  const lettuceCount = getLettuceCountForLevel(level);
  nextBreakLength = getRequiredSplitLength(lettuceCount);
  obstacleGroups = [];
  scoreElement.textContent = score;
  goldStar = null;
  lettuces = [];
  lettuces = createLettuces(lettuceCount);
  goldStar = createGoldStar();
  addGoldStarGuardBlockers();
  setStatus(`Level ${level}`);
  startReplayRecording();
}

function startGame() {
  if (gameState === "replay") {
    finishReplay();
    return;
  }

  if (gameState === "running") {
    return;
  }

  if (gameState === "ready" || gameState === "ended") {
    snakeName = normalizeSnakeName(snakeNameInput.value);
    snakeNameInput.value = snakeName;
    initAudio();
    resetGame();
  }

  waitForLevelStart();
}

function waitForLevelStart() {
  clearInterval(gameTimer);
  gameTimer = null;
  gameState = "waiting";
  overlay.classList.add("hidden");
  nameField.classList.add("hidden");
  pauseButton.setAttribute("aria-label", "Pause game");
  pauseButton.title = "Pause";
  pauseButton.textContent = "||";
  setStatus("Press any key to begin", true);
  draw();
}

function beginLevelPlay() {
  if (gameState !== "waiting") {
    return;
  }

  gameState = "running";
  setStatus("");
  setGameTimer();
}

function pauseGame() {
  if (gameState === "replay") {
    finishReplay();
    return;
  }

  if (gameState !== "running") {
    return;
  }

  gameState = "paused";
  clearInterval(gameTimer);
  gameTimer = null;
  overlay.classList.remove("hidden");
  overlayText.textContent = "Paused";
  nameField.classList.add("hidden");
  startButton.textContent = "Resume";
  pauseButton.setAttribute("aria-label", "Resume game");
  pauseButton.title = "Resume";
  pauseButton.textContent = "▶";
}

function endGame() {
  if (gameState === "demo" && !endingDemo) {
    finishDemo();
    return;
  }

  finalizeReplayRound("ended");
  gameState = "ended";
  clearInterval(gameTimer);
  clearInterval(interludeTimer);
  clearInterval(demoTimer);
  gameTimer = null;
  interludeTimer = null;
  demoTimer = null;
  snakeHasCrown = false;
  collectedStarCount = 0;
  bestScore = Math.max(bestScore, score);
  localStorage.setItem("snakeBestScore", String(bestScore));
  bestElement.textContent = bestScore;
  overlay.classList.remove("hidden");
  overlayText.textContent = `Final score: ${score}`;
  nameField.classList.remove("hidden");
  startButton.textContent = "Play Again";
}

function tick() {
  tickCount += 1;
  direction = queuedDirection;
  const head = snake[0];
  const nextHead = {
    x: head.x + direction.x,
    y: head.y + direction.y,
  };
  const eatenLettuceIndex = lettuces.findIndex((lettuce) => samePosition(nextHead, lettuce));
  const willEat = eatenLettuceIndex !== -1;
  const willCollectStar = goldStar && samePosition(nextHead, goldStar);

  if (isCollision(nextHead, willEat)) {
    endGame();
    captureReplayFrame();
    draw();
    return;
  }

  snake.unshift(nextHead);

  if (willCollectStar) {
    const starBonus = getGoldStarBonus();
    snakeHasCrown = true;
    collectedStarCount += 1;
    goldStar = null;
    score += starBonus;
    scoreElement.textContent = score;
    setStatus(`Gold star collected! +${starBonus}`);
  }

  if (willEat) {
    score += 10;
    scoreElement.textContent = score;
    lettuces.splice(eatenLettuceIndex, 1);
    if (lettuces.length === 0) {
      if (gameState === "demo") {
        lettuces = createDemoLettuces(demoLettuceCount);
        goldStar = createGoldStar();
        addGoldStarGuardBlockers();
        draw();
        return;
      }

      captureReplayFrame();
      finalizeReplayRound("completed");
      completeLevel();
      draw();
      return;
    }
  } else {
    snake.pop();
  }

  maybeBreakSnake();
  updateObstacleGroups();

  if (snake.some((segment) => isObstacleTile(segment))) {
    captureReplayFrame();
    endGame();
    draw();
    return;
  }

  captureReplayFrame();
  draw();
}

function makeImmediateMove() {
  const now = performance.now();

  if (gameState !== "running" || now - lastImmediateMoveAt < immediateMoveCooldownMs) {
    return;
  }

  lastImmediateMoveAt = now;
  clearInterval(gameTimer);
  gameTimer = null;
  tick();

  if (gameState === "running") {
    setGameTimer();
  }
}

function draw() {
  context.fillStyle = "#5f5f5f";
  context.fillRect(0, 0, canvas.width, canvas.height);

  drawGrid();
  lettuces.forEach(drawLettuce);
  drawGoldStar();
  obstacleGroups.forEach(drawObstacleGroup);
  snake.forEach(drawSnakeSegment);
  drawSnakeCrown();
  drawSnakeName();
}

function drawGrid() {
  context.strokeStyle = "#4f4f4f";
  context.lineWidth = 1;

  for (let index = 1; index < tileCount; index += 1) {
    const position = index * tileSize;
    context.beginPath();
    context.moveTo(position, 0);
    context.lineTo(position, canvas.height);
    context.moveTo(0, position);
    context.lineTo(canvas.width, position);
    context.stroke();
  }
}

function drawLettuce(lettuce) {
  const inset = tileSize * 0.18;
  context.fillStyle = "#39ff14";
  context.fillRect(
    lettuce.x * tileSize + inset,
    lettuce.y * tileSize + inset,
    tileSize - inset * 2,
    tileSize - inset * 2,
  );
}

function drawGoldStar() {
  if (!goldStar) {
    return;
  }

  const centerX = goldStar.x * tileSize + tileSize / 2;
  const centerY = goldStar.y * tileSize + tileSize / 2;
  const outerRadius = tileSize * 0.42;
  const innerRadius = tileSize * 0.18;

  context.fillStyle = "#ffd700";
  context.strokeStyle = "#fff3a3";
  context.lineWidth = 2;
  context.beginPath();

  for (let point = 0; point < 10; point += 1) {
    const radius = point % 2 === 0 ? outerRadius : innerRadius;
    const angle = -Math.PI / 2 + (point * Math.PI) / 5;
    const x = centerX + Math.cos(angle) * radius;
    const y = centerY + Math.sin(angle) * radius;

    if (point === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }

  context.closePath();
  context.fill();
  context.stroke();

}

function drawCrown(centerX, y) {
  context.save();
  context.shadowColor = "rgba(0, 0, 0, 0.55)";
  context.shadowBlur = 5;
  context.shadowOffsetY = 2;
  context.fillStyle = "#ffef5a";
  context.strokeStyle = "#2d2100";
  context.lineWidth = 2.5;
  context.beginPath();
  context.moveTo(centerX - tileSize * 0.42, y + tileSize * 0.22);
  context.lineTo(centerX - tileSize * 0.32, y - tileSize * 0.16);
  context.lineTo(centerX - tileSize * 0.11, y + tileSize * 0.08);
  context.lineTo(centerX, y - tileSize * 0.26);
  context.lineTo(centerX + tileSize * 0.11, y + tileSize * 0.08);
  context.lineTo(centerX + tileSize * 0.32, y - tileSize * 0.16);
  context.lineTo(centerX + tileSize * 0.42, y + tileSize * 0.22);
  context.closePath();
  context.fill();
  context.stroke();
  context.fillStyle = "#fff7a8";
  context.fillRect(centerX - tileSize * 0.34, y + tileSize * 0.14, tileSize * 0.68, tileSize * 0.12);
  context.restore();
}

function drawSnakeSegment(segment, index) {
  const inset = index === 0 ? 3 : 4;
  context.fillStyle = index === 0 ? "#ffc1e2" : "#ff5cb8";
  context.fillRect(
    segment.x * tileSize + inset,
    segment.y * tileSize + inset,
    tileSize - inset * 2,
    tileSize - inset * 2,
  );
}

function drawSnakeCrown() {
  if (!snakeHasCrown || snake.length === 0) {
    return;
  }

  const head = snake[0];
  drawCrown(head.x * tileSize + tileSize / 2, head.y * tileSize + tileSize * 0.1);
}

function drawSnakeName() {
  const letters = snakeName.replace(/\s+/g, "").split("");

  if (snake.length < letters.length + 2 || letters.length === 0) {
    return;
  }

  context.fillStyle = "#ffffff";
  context.font = "700 10px ui-sans-serif, system-ui, sans-serif";
  context.textAlign = "center";
  context.textBaseline = "middle";

  letters.forEach((letter, index) => {
    const segment = snake[index + 1];
    context.fillText(
      letter,
      segment.x * tileSize + tileSize / 2,
      segment.y * tileSize + tileSize / 2,
      tileSize - 6,
    );
  });
}

function drawObstacleGroup(group) {
  group.segments.forEach((segment) => drawObstacleSegment(segment, group.moving));
}

function drawObstacleSegment(segment, moving) {
  const inset = tileSize * 0.2;
  context.fillStyle = moving ? "#8c2fff" : "#b93a84";
  context.fillRect(
    segment.x * tileSize + inset,
    segment.y * tileSize + inset,
    tileSize - inset * 2,
    tileSize - inset * 2,
  );

  context.fillStyle = "rgba(255, 255, 255, 0.18)";
  context.fillRect(
    segment.x * tileSize + inset,
    segment.y * tileSize + inset,
    tileSize - inset * 2,
    3,
  );
}

function setGameTimer() {
  clearInterval(gameTimer);
  gameTimer = setInterval(tick, Number(speedSelect.value));
}

function maybeBreakSnake() {
  if (snake.length < nextBreakLength) {
    return;
  }

  const keepLength = Math.ceil(snake.length / 2);
  const brokenSegments = snake.slice(keepLength);
  obstacleGroups.push(createObstacleGroup(brokenSegments, false));
  snake = snake.slice(0, keepLength);
  nextBreakLength = snake.length + randomInt(nextBreakMinGrowth, nextBreakMaxGrowth);
  setStatus("Snake broke in half. Avoid the frozen piece!");
}

function createObstacleGroup(segments, moving, locked = false) {
  return {
    moving,
    locked,
    segments: segments.map((segment) => ({ ...segment })),
    nextSplitTick: tickCount + randomInt(obstacleSplitMinTicks, obstacleSplitMaxTicks),
  };
}

function updateObstacleGroups() {
  splitObstacleGroups();

  obstacleGroups
    .filter((group) => group.moving && tickCount % getMovingObstacleStepTicks() === 0)
    .forEach(moveObstacleGroup);
}

function splitObstacleGroups() {
  const newGroups = [];

  obstacleGroups.forEach((group) => {
    if (group.locked || group.moving || group.segments.length < 2 || tickCount < group.nextSplitTick) {
      return;
    }

    const splitIndex = randomInt(1, group.segments.length - 1);
    const movingSegments = group.segments.splice(splitIndex);
    group.nextSplitTick = tickCount + randomInt(obstacleSplitMinTicks, obstacleSplitMaxTicks);
    newGroups.push(createObstacleGroup(movingSegments, true));
    setStatus("A frozen piece split. One half is moving!");
  });

  obstacleGroups.push(...newGroups);
}

function moveObstacleGroup(group) {
  const nextDirection = chooseLettuceDefenseMove(group);

  if (!nextDirection) {
    return;
  }

  group.segments = group.segments.map((segment) => ({
    x: segment.x + nextDirection.x,
    y: segment.y + nextDirection.y,
  }));
}

function chooseLettuceDefenseMove(group) {
  const legalDirections = Object.values(directions).filter((candidate) =>
    canMoveObstacleGroup(group, candidate),
  );

  if (legalDirections.length === 0) {
    return null;
  }

  return legalDirections
    .map((candidate) => ({
      candidate,
      score: obstacleGuardScore(group, candidate) + Math.random() * 0.25,
    }))
    .sort((first, second) => first.score - second.score)[0].candidate;
}

function obstacleGuardScore(group, candidate) {
  const nextSegments = group.segments.map((segment) => ({
    x: segment.x + candidate.x,
    y: segment.y + candidate.y,
  }));

  return Math.min(...nextSegments.map(distanceToLettuceGuardRing));
}

function distanceToLettuceGuardRing(segment) {
  const targetLettuce = findClosestLettuce(segment);
  const guardTiles = Object.values(directions)
    .map((candidate) => ({
      x: targetLettuce.x + candidate.x,
      y: targetLettuce.y + candidate.y,
    }))
    .filter(
      (candidate) =>
        candidate.x >= 0 &&
        candidate.x < tileCount &&
        candidate.y >= 0 &&
        candidate.y < tileCount,
    );

  return Math.min(
    ...guardTiles.map(
      (guardTile) => Math.abs(segment.x - guardTile.x) + Math.abs(segment.y - guardTile.y),
    ),
  );
}

function canMoveObstacleGroup(group, candidate) {
  const nextSegments = group.segments.map((segment) => ({
    x: segment.x + candidate.x,
    y: segment.y + candidate.y,
  }));

  return nextSegments.every((segment) => {
    const outsideBoard =
      segment.x < 0 || segment.x >= tileCount || segment.y < 0 || segment.y >= tileCount;
    const hitsSnake = snake.some((snakeSegment) => samePosition(snakeSegment, segment));
    const hitsOtherObstacle = obstacleGroups.some((otherGroup) => {
      if (otherGroup === group) {
        return false;
      }

      return otherGroup.segments.some((otherSegment) => samePosition(otherSegment, segment));
    });

    return !outsideBoard && !hitsSnake && !hitsOtherObstacle && !isLettuceTile(segment) && !isStarTile(segment);
  });
}

function completeLevel() {
  if (level % 5 === 0) {
    beginInterlude();
    return;
  }

  advanceLevel();
}

function advanceLevel() {
  level += 1;
  levelElement.textContent = level;
  setupLevel();
  waitForLevelStart();
}

function beginInterlude() {
  clearInterval(gameTimer);
  clearInterval(interludeTimer);
  gameTimer = null;
  interludeTimer = null;
  gameState = "interlude";
  overlay.classList.add("hidden");
  nameField.classList.add("hidden");
  obstacleGroups = [];
  goldStar = null;
  interludePath = createSpiralPath();
  interludeIndex = startSnake.length - 1;
  snake = interludePath.slice(0, startSnake.length).reverse();
  lettuces = interludePath.slice(startSnake.length, startSnake.length + interludeLettuceCount);
  setStatus("Interlude: lettuce spiral!");
  draw();
  playInterludeBeat();
  interludeTimer = setInterval(runInterludeFrame, interludeFrameMs);
}

function runInterludeFrame() {
  interludeIndex += 1;

  if (interludeIndex >= interludePath.length || lettuces.length === 0) {
    finishInterlude();
    return;
  }

  const nextHead = interludePath[interludeIndex];
  snake.unshift({ ...nextHead });

  const eatenLettuceIndex = lettuces.findIndex((lettuce) => samePosition(lettuce, nextHead));
  if (eatenLettuceIndex !== -1) {
    lettuces.splice(eatenLettuceIndex, 1);
  } else {
    snake.pop();
  }

  if (snake.length > 12) {
    snake.pop();
  }

  draw();
}

function finishInterlude() {
  clearInterval(interludeTimer);
  interludeTimer = null;

  if (previewingInterlude) {
    previewingInterlude = false;
    resetGame();
    waitForLevelStart();
    return;
  }

  level += 1;
  levelElement.textContent = level;
  setupLevel();
  waitForLevelStart();
}

function showStartInterlude() {
  if (gameState !== "ready" && gameState !== "ended") {
    return;
  }

  snakeName = normalizeSnakeName(snakeNameInput.value);
  snakeNameInput.value = snakeName;
  initAudio();
  resetGame();
  previewingInterlude = true;
  beginInterlude();
}

function showDemo() {
  if (gameState !== "ready" && gameState !== "ended") {
    return;
  }

  snakeName = normalizeSnakeName(snakeNameInput.value);
  snakeNameInput.value = snakeName;
  initAudio();
  beginDemo();
}

function beginDemo() {
  clearInterval(gameTimer);
  clearInterval(interludeTimer);
  clearInterval(demoTimer);
  gameTimer = null;
  interludeTimer = null;
  demoTimer = null;
  gameState = "demo";
  overlay.classList.add("hidden");
  nameField.classList.add("hidden");
  level = demoLevel;
  levelElement.textContent = level;
  snakeHasCrown = false;
  collectedStarCount = 0;
  endingDemo = false;
  setupLevel();
  lettuces = createDemoLettuces(demoLettuceCount);
  score = 0;
  scoreElement.textContent = score;
  gameState = "demo";
  demoStartedAt = performance.now();
  setStatus("Demo: autoplaying level 12");
  draw();
  demoTimer = setInterval(runDemoFrame, demoFrameMs);
}

function runDemoFrame() {
  if (performance.now() - demoStartedAt >= demoMinDurationMs) {
    finishDemo();
    return;
  }

  const nextDirection = chooseDemoDirection();

  if (!nextDirection) {
    finishDemo();
    return;
  }

  queuedDirection = nextDirection;
  tick();
}

function finishDemo() {
  endingDemo = true;
  clearInterval(demoTimer);
  demoTimer = null;
  resetGame();
  waitForLevelStart();
  endingDemo = false;
}

function startReplayRecording() {
  if (gameState === "demo" || gameState === "replay") {
    return;
  }

  currentReplayFrames = [];
  captureReplayFrame();
}

function captureReplayFrame() {
  if (gameState === "demo" || gameState === "interlude" || gameState === "replay") {
    return;
  }

  currentReplayFrames.push(createReplayFrame());
}

function finalizeReplayRound(result) {
  if (currentReplayFrames.length < 2) {
    return;
  }

  replayRounds.push({
    level,
    result,
    speedMs: Number(speedSelect.value),
    frames: currentReplayFrames.map(cloneReplayFrame),
  });

  replayRounds = replayRounds.slice(-replayHistoryLimit);
}

function startReplay() {
  if (gameState === "replay") {
    finishReplay();
    return;
  }

  const round = replayRounds[replayRounds.length - 1];

  if (!round) {
    setStatus("No replay available yet");
    return;
  }

  replayRestoreSnapshot = createRestoreSnapshot();
  clearInterval(gameTimer);
  clearInterval(interludeTimer);
  clearInterval(demoTimer);
  clearInterval(replayTimer);
  gameTimer = null;
  interludeTimer = null;
  demoTimer = null;
  replayTimer = null;
  gameState = "replay";
  replayFrameIndex = 0;
  overlay.classList.add("hidden");
  nameField.classList.add("hidden");
  pauseButton.setAttribute("aria-label", "Stop replay");
  pauseButton.title = "Stop replay";
  pauseButton.textContent = "■";
  setStatus(`Replaying level ${round.level} at 1.5x`, true);
  showReplayFrame(round.frames[replayFrameIndex]);

  replayTimer = setInterval(() => {
    replayFrameIndex += 1;

    if (replayFrameIndex >= round.frames.length) {
      finishReplay();
      return;
    }

    showReplayFrame(round.frames[replayFrameIndex]);
  }, Math.max(20, round.speedMs / replaySpeedMultiplier));
}

function finishReplay() {
  clearInterval(replayTimer);
  replayTimer = null;

  if (!replayRestoreSnapshot) {
    return;
  }

  restoreFromSnapshot(replayRestoreSnapshot);
  replayRestoreSnapshot = null;
}

function createReplayFrame() {
  return {
    snake: clonePositions(snake),
    lettuces: clonePositions(lettuces),
    goldStar: goldStar ? { ...goldStar } : null,
    snakeHasCrown,
    obstacleGroups: cloneObstacleGroups(obstacleGroups),
    score,
    level,
    snakeName,
  };
}

function cloneReplayFrame(frame) {
  return {
    ...frame,
    snake: clonePositions(frame.snake),
    lettuces: clonePositions(frame.lettuces),
    goldStar: frame.goldStar ? { ...frame.goldStar } : null,
    obstacleGroups: cloneObstacleGroups(frame.obstacleGroups),
  };
}

function clonePositions(positions) {
  return positions.map((position) => ({ ...position }));
}

function cloneObstacleGroups(groups) {
  return groups.map((group) => ({
    ...group,
    segments: clonePositions(group.segments),
  }));
}

function createRestoreSnapshot() {
  return {
    frame: createReplayFrame(),
    gameState,
    direction: { ...direction },
    queuedDirection: { ...queuedDirection },
    nextBreakLength,
    tickCount,
    collectedStarCount,
    currentReplayFrames: currentReplayFrames.map(cloneReplayFrame),
    statusText: statusMessage.textContent,
    overlayHidden: overlay.classList.contains("hidden"),
    nameHidden: nameField.classList.contains("hidden"),
    overlayText: overlayText.textContent,
    startButtonText: startButton.textContent,
    pauseLabel: pauseButton.getAttribute("aria-label"),
    pauseTitle: pauseButton.title,
    pauseText: pauseButton.textContent,
  };
}

function showReplayFrame(frame) {
  applyReplayFrame(frame);
  draw();
}

function applyReplayFrame(frame) {
  snake = clonePositions(frame.snake);
  lettuces = clonePositions(frame.lettuces);
  goldStar = frame.goldStar ? { ...frame.goldStar } : null;
  snakeHasCrown = frame.snakeHasCrown;
  obstacleGroups = cloneObstacleGroups(frame.obstacleGroups);
  score = frame.score;
  level = frame.level;
  snakeName = frame.snakeName;
  scoreElement.textContent = score;
  levelElement.textContent = level;
}

function restoreFromSnapshot(snapshot) {
  applyReplayFrame(snapshot.frame);
  gameState = snapshot.gameState;
  direction = { ...snapshot.direction };
  queuedDirection = { ...snapshot.queuedDirection };
  nextBreakLength = snapshot.nextBreakLength;
  tickCount = snapshot.tickCount;
  collectedStarCount = snapshot.collectedStarCount;
  currentReplayFrames = snapshot.currentReplayFrames.map(cloneReplayFrame);
  statusMessage.textContent = snapshot.statusText;
  overlay.classList.toggle("hidden", snapshot.overlayHidden);
  nameField.classList.toggle("hidden", snapshot.nameHidden);
  overlayText.textContent = snapshot.overlayText;
  startButton.textContent = snapshot.startButtonText;
  pauseButton.setAttribute("aria-label", snapshot.pauseLabel);
  pauseButton.title = snapshot.pauseTitle;
  pauseButton.textContent = snapshot.pauseText;
  draw();

  if (gameState === "running") {
    setGameTimer();
  }
}

function createDemoLettuces(count) {
  const nextLettuces = [];
  const candidates = [];

  for (let y = 1; y < tileCount - 1; y += 1) {
    for (let x = 1; x < tileCount - 1; x += 1) {
      const candidate = { x, y };

      if (!isOccupied(candidate) && distanceFromSnakeHead(candidate) > 5) {
        candidates.push(candidate);
      }
    }
  }

  candidates
    .map((candidate) => ({
      candidate,
      score: distanceFromSnakeHead(candidate) + Math.random() * 8,
    }))
    .sort((first, second) => second.score - first.score)
    .some(({ candidate }) => {
      if (
        nextLettuces.every(
          (lettuce) => Math.abs(lettuce.x - candidate.x) + Math.abs(lettuce.y - candidate.y) >= 4,
        )
      ) {
        nextLettuces.push(candidate);
      }

      return nextLettuces.length >= count;
    });

  while (nextLettuces.length < count) {
    nextLettuces.push(createLettuce(nextLettuces));
  }

  return nextLettuces;
}

function chooseDemoDirection() {
  const targets = [...lettuces];

  if (goldStar) {
    targets.push(goldStar);
  }

  const bestPath = targets
    .map((target) => findDemoPath(target))
    .filter(Boolean)
    .sort((first, second) => first.length - second.length)[0];

  if (bestPath && bestPath.length > 0) {
    return bestPath[0];
  }

  return chooseDemoSurvivalMove();
}

function findDemoPath(target) {
  const queue = [{ position: snake[0], path: [] }];
  const visited = new Set([positionKey(snake[0])]);

  for (let queueIndex = 0; queueIndex < queue.length; queueIndex += 1) {
    const current = queue[queueIndex];

    if (samePosition(current.position, target)) {
      return current.path;
    }

    Object.values(directions).forEach((candidate) => {
      const nextPosition = {
        x: current.position.x + candidate.x,
        y: current.position.y + candidate.y,
      };
      const key = positionKey(nextPosition);

      if (visited.has(key) || isBlockedForDemoPath(nextPosition, target)) {
        return;
      }

      visited.add(key);
      queue.push({
        position: nextPosition,
        path: [...current.path, candidate],
      });
    });
  }

  return null;
}

function isBlockedForDemoPath(position, target) {
  const outsideBoard =
    position.x < 0 || position.x >= tileCount || position.y < 0 || position.y >= tileCount;
  const hitObstacle = isObstacleTile(position);
  const hitBody = snake.slice(0, -1).some((segment) => samePosition(segment, position));

  return outsideBoard || hitObstacle || (hitBody && !samePosition(position, target));
}

function chooseDemoSurvivalMove() {
  return Object.values(directions)
    .filter((candidate) => {
      const nextPosition = {
        x: snake[0].x + candidate.x,
        y: snake[0].y + candidate.y,
      };
      const willGrow =
        lettuces.some((lettuce) => samePosition(lettuce, nextPosition)) ||
        Boolean(goldStar && samePosition(goldStar, nextPosition));

      return !isCollision(nextPosition, willGrow);
    })
    .map((candidate) => ({
      candidate,
      score: demoOpenSpaceScore(candidate),
    }))
    .sort((first, second) => second.score - first.score)[0]?.candidate || null;
}

function demoOpenSpaceScore(candidate) {
  const nextPosition = {
    x: snake[0].x + candidate.x,
    y: snake[0].y + candidate.y,
  };

  return Object.values(directions).filter((nextCandidate) => {
    const nearbyPosition = {
      x: nextPosition.x + nextCandidate.x,
      y: nextPosition.y + nextCandidate.y,
    };

    return !isBlockedForDemoPath(nearbyPosition, nextPosition);
  }).length;
}

function positionKey(position) {
  return `${position.x},${position.y}`;
}

function initAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;

  if (!AudioContext) {
    return;
  }

  audioContext = audioContext || new AudioContext();

  if (audioContext.state === "suspended") {
    audioContext.resume();
  }
}

function playInterludeBeat() {
  initAudio();

  if (!audioContext) {
    return;
  }

  const startTime = audioContext.currentTime + 0.02;
  const beatLength = 0.18;
  const notes = [220, 277.18, 329.63, 440, 329.63, 277.18, 246.94, 329.63];

  for (let step = 0; step < 36; step += 1) {
    const time = startTime + step * beatLength;
    playSynthNote(notes[step % notes.length], time, beatLength * 0.82, 0.045);

    if (step % 4 === 0) {
      playPercussion(90, time, 0.08, 0.16);
    }

    if (step % 4 === 2) {
      playPercussion(180, time, 0.05, 0.07);
    }
  }
}

function playSynthNote(frequency, startTime, duration, volume) {
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();

  oscillator.type = "square";
  oscillator.frequency.setValueAtTime(frequency, startTime);
  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.exponentialRampToValueAtTime(volume, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.02);
}

function playPercussion(frequency, startTime, duration, volume) {
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();

  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(frequency, startTime);
  oscillator.frequency.exponentialRampToValueAtTime(45, startTime + duration);
  gain.gain.setValueAtTime(volume, startTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
  oscillator.connect(gain);
  gain.connect(audioContext.destination);
  oscillator.start(startTime);
  oscillator.stop(startTime + duration + 0.02);
}

function createSpiralPath() {
  const path = [];
  const min = 1;
  const max = tileCount - 2;
  const visited = new Set();
  const turns = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: 0, y: -1 },
  ];
  let x = min;
  let y = min;
  let turnIndex = 0;

  for (let step = 0; step < (max - min + 1) ** 2; step += 1) {
    path.push({ x, y });
    visited.add(`${x},${y}`);

    let nextX = x + turns[turnIndex].x;
    let nextY = y + turns[turnIndex].y;
    const blocked =
      nextX < min || nextX > max || nextY < min || nextY > max || visited.has(`${nextX},${nextY}`);

    if (blocked) {
      turnIndex = (turnIndex + 1) % turns.length;
      nextX = x + turns[turnIndex].x;
      nextY = y + turns[turnIndex].y;
    }

    if (
      nextX < min ||
      nextX > max ||
      nextY < min ||
      nextY > max ||
      visited.has(`${nextX},${nextY}`)
    ) {
      break;
    }

    x = nextX;
    y = nextY;
  }

  return path;
}

function getLettuceCountForLevel(currentLevel) {
  return levelOneLettuceCount + currentLevel - 1;
}

function getRequiredSplitLength(lettuceCount) {
  const latestGuaranteedLength = startSnake.length + lettuceCount - 1;

  return randomInt(firstBreakMinLength, Math.max(firstBreakMinLength, latestGuaranteedLength));
}

function getMovingObstacleStepTicks() {
  return Math.max(fastestMovingObstacleStepTicks, slowestMovingObstacleStepTicks - level + 1);
}

function getGoldStarBonus() {
  return 100 + collectedStarCount * 50;
}

function normalizeSnakeName(name) {
  const trimmedName = name.trim();

  return trimmedName || "Pinkie";
}

function setStatus(message, persistent = false) {
  clearTimeout(statusTimer);
  statusMessage.textContent = message;

  if (message && !persistent) {
    statusTimer = setTimeout(() => {
      statusMessage.textContent = "";
    }, 1600);
  }
}

function createLettuces(count) {
  const nextLettuces = [];

  while (nextLettuces.length < count) {
    nextLettuces.push(createLettuce(nextLettuces));
  }

  return nextLettuces;
}

function createGoldStar() {
  const candidateTiles = [];

  for (let y = goldStarCandidatePadding; y < tileCount - goldStarCandidatePadding; y += 1) {
    for (let x = goldStarCandidatePadding; x < tileCount - goldStarCandidatePadding; x += 1) {
      candidateTiles.push({ x, y });
    }
  }

  const challengingTiles = candidateTiles
    .filter((candidate) => !isOccupied(candidate))
    .sort((first, second) => starChallengeScore(second) - starChallengeScore(first));

  if (challengingTiles.length === 0) {
    return null;
  }

  const topCandidateCount = Math.max(
    1,
    Math.ceil(challengingTiles.length * goldStarTopCandidateFraction),
  );
  const topCandidates = challengingTiles.slice(0, topCandidateCount);

  return topCandidates[randomInt(0, topCandidates.length - 1)] || null;
}

function addGoldStarGuardBlockers() {
  if (!goldStar) {
    return;
  }

  const opening = chooseGoldStarOpening();
  const blockerCandidates = getGoldStarGuardCandidates(opening)
    .filter((candidate) => !isOccupied(candidate) && (!opening || !samePosition(candidate, opening)))
    .sort((first, second) => distanceFromSnakeHead(second) - distanceFromSnakeHead(first));
  const blockers = blockerCandidates.slice(0, starGuardBlockerCount);

  if (blockers.length > 0) {
    obstacleGroups.push(createObstacleGroup(blockers, false, true));
  }
}

function chooseGoldStarOpening() {
  const adjacentTiles = Object.values(directions)
    .map((candidate) => ({
      x: goldStar.x + candidate.x,
      y: goldStar.y + candidate.y,
    }))
    .filter(
      (candidate) =>
        candidate.x > 0 &&
        candidate.x < tileCount - 1 &&
        candidate.y > 0 &&
        candidate.y < tileCount - 1 &&
        !isOccupied(candidate),
    )
    .sort((first, second) => distanceFromSnakeHead(first) - distanceFromSnakeHead(second));

  return adjacentTiles[0] || null;
}

function getGoldStarGuardCandidates(opening) {
  const candidates = [];

  for (let y = goldStar.y - 2; y <= goldStar.y + 2; y += 1) {
    for (let x = goldStar.x - 2; x <= goldStar.x + 2; x += 1) {
      const candidate = { x, y };
      const distance = Math.abs(x - goldStar.x) + Math.abs(y - goldStar.y);

      if (
        distance > 0 &&
        distance <= 3 &&
        x > 0 &&
        x < tileCount - 1 &&
        y > 0 &&
        y < tileCount - 1 &&
        (!opening || !samePosition(candidate, opening))
      ) {
        candidates.push(candidate);
      }
    }
  }

  return candidates;
}

function createLettuce(existingLettuces = []) {
  let candidate;

  do {
    candidate = {
      x: Math.floor(Math.random() * tileCount),
      y: Math.floor(Math.random() * tileCount),
    };
  } while (
    isOccupied(candidate) ||
    existingLettuces.some((lettuce) => samePosition(lettuce, candidate))
  );

  return candidate;
}

function isCollision(position, willGrow) {
  const outsideBoard =
    position.x < 0 || position.x >= tileCount || position.y < 0 || position.y >= tileCount;
  const body = willGrow ? snake : snake.slice(0, -1);
  const hitSelf = body.some((segment) => segment.x === position.x && segment.y === position.y);
  const hitObstacle = isObstacleTile(position);

  return outsideBoard || hitSelf || hitObstacle;
}

function isOccupied(position) {
  return (
    snake.some((segment) => samePosition(segment, position)) ||
    isObstacleTile(position) ||
    isLettuceTile(position) ||
    isStarTile(position)
  );
}

function isLettuceTile(position) {
  return Array.isArray(lettuces) && lettuces.some((lettuce) => samePosition(lettuce, position));
}

function findClosestLettuce(position) {
  if (!Array.isArray(lettuces) || lettuces.length === 0) {
    return { x: Math.floor(tileCount / 2), y: Math.floor(tileCount / 2) };
  }

  return lettuces
    .map((lettuce) => ({
      lettuce,
      distance: Math.abs(position.x - lettuce.x) + Math.abs(position.y - lettuce.y),
    }))
    .sort((first, second) => first.distance - second.distance)[0].lettuce;
}

function isStarTile(position) {
  return Boolean(goldStar && samePosition(goldStar, position));
}

function distanceFromSnakeHead(position) {
  return Math.abs(position.x - snake[0].x) + Math.abs(position.y - snake[0].y);
}

function starChallengeScore(position) {
  const nearestLettuceDistance = Math.min(
    ...lettuces.map((lettuce) => Math.abs(position.x - lettuce.x) + Math.abs(position.y - lettuce.y)),
  );
  const distanceFromCenter =
    Math.abs(position.x - (tileCount - 1) / 2) + Math.abs(position.y - (tileCount - 1) / 2);
  const cornerDistance = Math.min(
    Math.abs(position.x) + Math.abs(position.y),
    Math.abs(tileCount - 1 - position.x) + Math.abs(position.y),
    Math.abs(position.x) + Math.abs(tileCount - 1 - position.y),
    Math.abs(tileCount - 1 - position.x) + Math.abs(tileCount - 1 - position.y),
  );

  return (
    distanceFromSnakeHead(position) * 1.6 +
    nearestLettuceDistance +
    cornerDistance * 0.6 -
    distanceFromCenter * 0.35 +
    Math.random() * 10
  );
}

function isObstacleTile(position) {
  return obstacleGroups.some((group) =>
    group.segments.some((segment) => samePosition(segment, position)),
  );
}

function samePosition(first, second) {
  return first.x === second.x && first.y === second.y;
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function queueDirection(nextDirection) {
  if (gameState === "replay") {
    finishReplay();
    return;
  }

  const candidate = directions[nextDirection];

  if (!candidate) {
    return;
  }

  if (gameState === "waiting") {
    const reversing = candidate.x + direction.x === 0 && candidate.y + direction.y === 0;

    if (!reversing) {
      queuedDirection = candidate;
    }

    beginLevelPlay();
    return;
  }

  const reversing = candidate.x + direction.x === 0 && candidate.y + direction.y === 0;

  if (!reversing) {
    queuedDirection = candidate;
    makeImmediateMove();
  }

  if (gameState === "ready" || gameState === "ended") {
    startGame();
  }
}

function handleKeydown(event) {
  if (event.key === "r" || event.key === "R") {
    event.preventDefault();
    startReplay();
    return;
  }

  if (event.target === snakeNameInput && event.key !== "Enter") {
    return;
  }

  const keyDirections = {
    ArrowUp: "up",
    w: "up",
    W: "up",
    ArrowDown: "down",
    s: "down",
    S: "down",
    ArrowLeft: "left",
    a: "left",
    A: "left",
    ArrowRight: "right",
    d: "right",
    D: "right",
  };

  if (event.key === " " || event.key === "Enter") {
    event.preventDefault();
    if (gameState === "replay") {
      finishReplay();
    } else if (gameState === "waiting") {
      beginLevelPlay();
    } else {
      gameState === "running" ? pauseGame() : startGame();
    }
    return;
  }

  if (gameState === "waiting") {
    event.preventDefault();
    if (keyDirections[event.key]) {
      queueDirection(keyDirections[event.key]);
    } else {
      beginLevelPlay();
    }
    return;
  }

  if (keyDirections[event.key]) {
    event.preventDefault();
    queueDirection(keyDirections[event.key]);
  }
}

startButton.addEventListener("click", startGame);
interludeButton.addEventListener("click", showStartInterlude);
demoButton.addEventListener("click", showDemo);
pauseButton.addEventListener("click", () => {
  gameState === "running" ? pauseGame() : startGame();
});
speedSelect.addEventListener("change", () => {
  if (gameState === "running") {
    setGameTimer();
  }
});
document.addEventListener("keydown", handleKeydown);

controlButtons.forEach((button) => {
  button.addEventListener("click", () => queueDirection(button.dataset.direction));
});

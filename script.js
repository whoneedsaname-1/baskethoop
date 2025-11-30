const canvas = document.getElementById('game-canvas');
const ctx = canvas.getContext('2d');

// Game Constants
const GRAVITY = 0.4;
const BOUNCE_DAMPING = 0.6;
const DRAG = 0.99;
const GROUND_Y_OFFSET = 50;
const MAX_POWER = 30;
const POWER_SCALE = 0.15;

// Game State
const STATE = {
    MENU: 'MENU',
    AIMING: 'AIMING', // User can drag to aim
    SHOOTING: 'SHOOTING', // Ball is in air
    COMPUTER_TURN: 'COMPUTER_TURN',
    GAME_OVER: 'GAME_OVER'
};

let currentState = STATE.MENU;
let playerScore = 0;
let computerScore = 0;
let shotsTaken = 0;
const TOTAL_SHOTS = 5;

let turnTimer = null; // Failsafe timer
let difficulty = 'AMATEUR'; // Default

// Drag State
let isDragging = false;
let dragStart = { x: 0, y: 0 };
let dragCurrent = { x: 0, y: 0 };
let currentTurnStartPos = { x: 0, y: 0 };

// Resize handling
function resize() {
    canvas.width = canvas.parentElement.clientWidth;
    canvas.height = canvas.parentElement.clientHeight;
}
window.addEventListener('resize', resize);
resize();

// Classes
class Vector {
    constructor(x, y) {
        this.x = x;
        this.y = y;
    }
    add(v) { this.x += v.x; this.y += v.y; }
    mult(s) { this.x *= s; this.y *= s; }
    copy() { return new Vector(this.x, this.y); }
}

class Particle {
    constructor(x, y, color) {
        this.pos = new Vector(x, y);
        this.vel = new Vector((Math.random() - 0.5) * 5, (Math.random() - 0.5) * 5);
        this.life = 1.0;
        this.decay = 0.02 + Math.random() * 0.03;
        this.color = color;
        this.size = 2 + Math.random() * 3;
    }

    update() {
        this.pos.add(this.vel);
        this.vel.y += 0.1; // Gravity
        this.life -= this.decay;
    }

    draw() {
        ctx.globalAlpha = this.life;
        ctx.fillStyle = this.color;
        ctx.beginPath();
        ctx.arc(this.pos.x, this.pos.y, this.size, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1.0;
    }
}

let particles = [];

function createExplosion(x, y, color) {
    for (let i = 0; i < 20; i++) {
        particles.push(new Particle(x, y, color));
    }
}

class Ball {
    constructor(x, y) {
        this.pos = new Vector(x, y);
        this.vel = new Vector(0, 0);
        this.radius = 15;
        this.active = false;
        this.scored = false;
        this.scored_trigger = false;
    }

    reset(x, y) {
        this.pos = new Vector(x, y);
        this.vel = new Vector(0, 0);
        this.active = false;
        this.scored = false;
        this.scored_trigger = false;
    }

    shoot(velX, velY) {
        this.vel.x = velX;
        this.vel.y = velY;
        this.active = true;

        // Failsafe: End turn after 8 seconds regardless of physics
        if (turnTimer) clearTimeout(turnTimer);
        turnTimer = setTimeout(() => {
            if (this.active) {
                this.active = false;
                handleTurnEnd();
            }
        }, 8000);
    }

    update() {
        if (!this.active) return;

        this.vel.y += GRAVITY;
        this.vel.mult(DRAG);
        this.pos.add(this.vel);

        // Ground Collision
        if (this.pos.y + this.radius > canvas.height - GROUND_Y_OFFSET) {
            this.pos.y = canvas.height - GROUND_Y_OFFSET - this.radius;
            this.vel.y *= -BOUNCE_DAMPING;
            this.vel.x *= 0.9; // Friction

            // Stop if slow enough
            if (Math.abs(this.vel.y) < 1.0) {
                this.vel.y = 0;
            }
        }

        // Wall Collision (Left/Right)
        if (this.pos.x - this.radius < 0 || this.pos.x + this.radius > canvas.width) {
            this.vel.x *= -BOUNCE_DAMPING;
            if (this.pos.x - this.radius < 0) this.pos.x = this.radius;
            if (this.pos.x + this.radius > canvas.width) this.pos.x = canvas.width - this.radius;
        }
    }

    draw() {
        ctx.beginPath();
        ctx.arc(this.pos.x, this.pos.y, this.radius, 0, Math.PI * 2);
        ctx.fillStyle = '#ea580c'; // Orange
        ctx.fill();
        ctx.strokeStyle = '#9a3412';
        ctx.lineWidth = 2;
        ctx.stroke();

        // Shine
        ctx.beginPath();
        ctx.arc(this.pos.x - 5, this.pos.y - 5, 4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.3)';
        ctx.fill();
    }
}

class Hoop {
    constructor() {
        this.x = 0;
        this.y = 0;
        this.rimRadius = 25;
        this.backboardW = 10;
        this.backboardH = 100;
        this.rimThickness = 3;
    }

    updatePosition() {
        this.x = canvas.width - 100;
        this.y = canvas.height - 300;
    }

    checkCollision(ball) {
        if (ball.scored) return false;

        // Rim Points (Side view: Front rim point and Back rim point)
        // Rim line is from (x-50, y+20) to (x, y+20)
        const rimY = this.y + 20;
        const frontRimX = this.x - 50;
        const backRimX = this.x; // Connected to backboard

        // Difficulty Adjustments
        let rimForgiveness = 0; // Extra space allowed
        if (difficulty === 'BEGINNER') rimForgiveness = 6;
        else if (difficulty === 'AMATEUR') rimForgiveness = 2;
        else if (difficulty === 'PRO') rimForgiveness = -1;

        // 1. Check Collision with Front Rim Point
        this.resolveCircleCollision(ball, frontRimX, rimY);

        // 2. Check Collision with Back Rim Point (slightly offset so it doesn't clip backboard too much)
        this.resolveCircleCollision(ball, backRimX - 2, rimY);

        // 3. Backboard Collision (Two-sided)
        // Backboard is a rectangle at (this.x, this.y - 50) with width 10 and height 100
        if (ball.pos.x + ball.radius > this.x && ball.pos.x - ball.radius < this.x + 10 &&
            ball.pos.y + ball.radius > this.y - 50 && ball.pos.y - ball.radius < this.y + 50) {

            // Determine which side was hit based on ball center
            if (ball.pos.x < this.x + 5) {
                // Hit front (left side)
                ball.vel.x = -Math.abs(ball.vel.x) * BOUNCE_DAMPING;
                ball.pos.x = this.x - ball.radius;
            } else {
                // Hit back (right side)
                ball.vel.x = Math.abs(ball.vel.x) * BOUNCE_DAMPING;
                ball.pos.x = this.x + 10 + ball.radius;
            }
        }

        // 4. Scoring Logic
        if (ball.vel.y > 0 &&
            ball.pos.x > frontRimX + 5 - rimForgiveness && ball.pos.x < backRimX - 5 + rimForgiveness &&
            ball.pos.y > rimY - 10 && ball.pos.y < rimY + 10) {
            ball.scored = true;
            return true;
        }
        return false;
    }

    resolveCircleCollision(ball, cx, cy) {
        const dx = ball.pos.x - cx;
        const dy = ball.pos.y - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const minDist = ball.radius + this.rimThickness;

        if (dist < minDist) {
            // Collision detected!
            // Calculate normal vector
            const nx = dx / dist;
            const ny = dy / dist;

            // Move ball out of collision
            const overlap = minDist - dist;
            ball.pos.x += nx * overlap;
            ball.pos.y += ny * overlap;

            // Reflect velocity
            // v' = v - 2 * (v . n) * n
            const dot = ball.vel.x * nx + ball.vel.y * ny;

            // Add some energy loss (damping)
            const bounce = 0.85;

            ball.vel.x = (ball.vel.x - 2 * dot * nx) * bounce;
            ball.vel.y = (ball.vel.y - 2 * dot * ny) * bounce;
        }
    }

    draw() {
        this.updatePosition();

        // Post
        ctx.fillStyle = '#64748b';
        ctx.fillRect(this.x, this.y, 10, 300); // Pole down

        // Backboard
        ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.fillRect(this.x, this.y - 50, this.backboardW, this.backboardH);
        ctx.strokeStyle = '#ef4444';
        ctx.strokeRect(this.x + 2, this.y - 20, 6, 40); // Inner square

        // Net (Simple lines)
        ctx.beginPath();
        ctx.moveTo(this.x - 5, this.y + 20);
        ctx.lineTo(this.x - 15, this.y + 60);
        ctx.lineTo(this.x - 35, this.y + 60);
        ctx.lineTo(this.x - 45, this.y + 20);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Rim (Draw last to be on top of net)
        ctx.beginPath();
        ctx.moveTo(this.x, this.y + 20);
        ctx.lineTo(this.x - 50, this.y + 20);
        ctx.strokeStyle = '#ea580c';
        ctx.lineWidth = 4;
        ctx.stroke();

        // Draw Rim Points (Visual debug/polish)
        ctx.beginPath();
        ctx.arc(this.x - 50, this.y + 20, 3, 0, Math.PI * 2); // Front
        ctx.arc(this.x, this.y + 20, 3, 0, Math.PI * 2); // Back
        ctx.fillStyle = '#c2410c';
        ctx.fill();
    }
}

// Instances
const ball = new Ball(100, canvas.height - 100);
const hoop = new Hoop();

// Input Handling
canvas.addEventListener('mousedown', onPointerDown);
canvas.addEventListener('mousemove', onPointerMove);
window.addEventListener('mouseup', onPointerUp);

canvas.addEventListener('touchstart', (e) => {
    if (e.target == canvas) e.preventDefault();
    onPointerDown(e.touches[0]);
}, { passive: false });

canvas.addEventListener('touchmove', (e) => {
    if (e.target == canvas) e.preventDefault();
    onPointerMove(e.touches[0]);
}, { passive: false });

window.addEventListener('touchend', (e) => {
    onPointerUp(e.changedTouches[0]);
});

function onPointerDown(e) {
    if (currentState !== STATE.AIMING) return;

    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    // Check if clicked near ball
    const dist = Math.sqrt(Math.pow(x - ball.pos.x, 2) + Math.pow(y - ball.pos.y, 2));
    if (dist < 80) { // Even more generous hit area
        isDragging = true;
        dragStart = { x: ball.pos.x, y: ball.pos.y };
        dragCurrent = { x: x, y: y };
    }
}

function onPointerMove(e) {
    if (!isDragging) return;
    const rect = canvas.getBoundingClientRect();
    dragCurrent = {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
    };
}

function onPointerUp(e) {
    if (!isDragging) return;
    isDragging = false;

    // Calculate velocity
    // Vector from dragStart to dragCurrent (Drag Forward)
    let dx = dragCurrent.x - dragStart.x;
    let dy = dragCurrent.y - dragStart.y;

    let power = Math.sqrt(dx * dx + dy * dy) * POWER_SCALE;
    let angle = Math.atan2(dy, dx);

    // Cap power
    if (power > MAX_POWER) power = MAX_POWER;

    let velX = Math.cos(angle) * power;
    let velY = Math.sin(angle) * power;

    // Add slight human imperfection (jitter)
    // Small random angle deviation +/- 1 degree
    let jitter = (Math.random() - 0.5) * 0.05;
    let ca = Math.cos(jitter);
    let sa = Math.sin(jitter);
    let jVelX = velX * ca - velY * sa;
    let jVelY = velX * sa + velY * ca;
    velX = jVelX;
    velY = jVelY;

    // Only shoot if dragged enough
    if (power > 2) {
        currentState = STATE.SHOOTING;
        ball.shoot(velX, velY);
    }
}

// UI Elements
const startScreen = document.getElementById('start-screen');
const gameOverScreen = document.getElementById('game-over-screen');
const startBtn = document.getElementById('start-btn');
const restartBtn = document.getElementById('restart-btn');
const playerScoreEl = document.getElementById('player-score');
const computerScoreEl = document.getElementById('computer-score');
const turnIndicator = document.getElementById('turn-indicator');
const resultTitle = document.getElementById('result-title');
const resultMessage = document.getElementById('result-message');

// Event Listeners
// Event Listeners
// startBtn.addEventListener('click', startGame); // Removed, handled by difficulty buttons now
restartBtn.addEventListener('click', () => {
    // Show start screen again to pick difficulty
    gameOverScreen.classList.remove('active');
    gameOverScreen.classList.add('hidden');
    startScreen.classList.remove('hidden');
    startScreen.classList.add('active');
});

document.querySelectorAll('.difficulty-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        difficulty = e.target.dataset.difficulty;
        startGame();
    });
});

function startGame() {
    playerScore = 0;
    computerScore = 0;
    shotsTaken = 0;
    updateUI();

    startScreen.classList.add('hidden');
    startScreen.classList.remove('active');
    gameOverScreen.classList.add('hidden');
    gameOverScreen.classList.remove('active');

    startTurn();
}
function startTurn() {
    currentState = STATE.AIMING;
    // Random spot for new turn
    // Varied range: from 50px up to hoop area (approx width - 350)
    let maxX = Math.max(100, canvas.width - 400);
    let startX = 50 + Math.random() * (maxX - 50);

    // Random height: From floor up to ~300px high
    let minY = canvas.height - 350;
    let maxY = canvas.height - GROUND_Y_OFFSET - 15;
    let startY = minY + Math.random() * (maxY - minY);

    currentTurnStartPos = { x: startX, y: startY };
    ball.reset(currentTurnStartPos.x, currentTurnStartPos.y);
    updateUI();
}

function updateUI() {
    playerScoreEl.textContent = playerScore;
    computerScoreEl.textContent = computerScore;

    if (currentState === STATE.AIMING) {
        turnIndicator.textContent = "YOUR TURN";
        turnIndicator.style.color = "#f59e0b";
    } else if (currentState === STATE.COMPUTER_TURN) {
        turnIndicator.textContent = "COMPUTER'S TURN";
        turnIndicator.style.color = "#ef4444";
    }
}

function computerShoot() {
    // Simple AI
    setTimeout(() => {
        // Calculate shot
        let dx = (hoop.x - 40) - ball.pos.x;
        let dy = (hoop.y) - ball.pos.y;

        // High arc shot
        let dist = Math.sqrt(dx * dx + dy * dy);
        let angle = -Math.PI / 2.5; // High arc

        // AI Accuracy based on Difficulty
        let noiseFactor = 0;
        if (difficulty === 'BEGINNER') noiseFactor = 4.0; // Very inaccurate
        else if (difficulty === 'AMATEUR') noiseFactor = 2.0; // Normal
        else if (difficulty === 'PRO') noiseFactor = 0.5; // Sharpshooter

        let power = dist * 0.052 + (Math.random() - 0.5) * noiseFactor;

        let velX = Math.cos(angle) * power;
        let velY = Math.sin(angle) * power;

        ball.shoot(velX, velY);
    }, 1000);
}

// Trajectory Visualization
function drawTrajectory() {
    if (!isDragging) return;

    // Drag Forward Logic
    let dx = dragCurrent.x - dragStart.x;
    let dy = dragCurrent.y - dragStart.y;

    let power = Math.sqrt(dx * dx + dy * dy) * POWER_SCALE;
    let angle = Math.atan2(dy, dx);
    if (power > MAX_POWER) power = MAX_POWER;

    let velX = Math.cos(angle) * power;
    let velY = Math.sin(angle) * power;

    let simX = ball.pos.x;
    let simY = ball.pos.y;
    let simVelX = velX;
    let simVelY = velY;

    ctx.beginPath();
    ctx.moveTo(simX, simY);

    for (let i = 0; i < 30; i++) { // Simulate 30 frames
        simVelY += GRAVITY;
        simVelX *= DRAG; // Drag isn't applied to gravity usually but let's match physics
        simVelY *= DRAG;
        simX += simVelX;
        simY += simVelY;

        ctx.lineTo(simX, simY);
    }

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
}

// Game Loop
function loop() {
    // Clear
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Draw Court
    drawCourt();

    // Updates
    ball.update();

    // Update Particles
    for (let i = particles.length - 1; i >= 0; i--) {
        particles[i].update();
        if (particles[i].life <= 0) {
            particles.splice(i, 1);
        }
    }

    if (ball.active) {
        if (hoop.checkCollision(ball)) {
            // Scored!
            createExplosion(hoop.x, hoop.y + 20, '#f59e0b'); // Sparkles
            if (currentState === STATE.SHOOTING) {
                if (!ball.scored_trigger) {
                    playerScore++;
                    ball.scored_trigger = true;
                }
            } else if (currentState === STATE.COMPUTER_TURN) {
                if (!ball.scored_trigger) {
                    computerScore++;
                    ball.scored_trigger = true;
                }
            }
        }

        // Turn End Logic
        // Check if ball is stopped or out of bounds
        let isStopped = Math.abs(ball.vel.x) < 0.1 && Math.abs(ball.vel.y) < 0.1 && ball.pos.y > canvas.height - 100;
        let isOutOfBounds = ball.pos.x > canvas.width + 50 || ball.pos.x < -50;

        if (isStopped || isOutOfBounds) {
            if (turnTimer) clearTimeout(turnTimer); // Clear failsafe if natural end
            ball.active = false;
            handleTurnEnd();
        }
    }

    // Draw
    hoop.draw();
    ball.draw();
    drawTrajectory();

    // Draw Particles
    particles.forEach(p => p.draw());

    requestAnimationFrame(loop);
}

function handleTurnEnd() {
    updateUI();
    if (currentState === STATE.SHOOTING) {
        // Player finished, now computer
        currentState = STATE.COMPUTER_TURN;
        // Computer shoots from the SAME spot the player started at
        ball.reset(currentTurnStartPos.x, currentTurnStartPos.y);
        computerShoot();
    } else if (currentState === STATE.COMPUTER_TURN) {
        // Computer finished
        shotsTaken++;
        if (shotsTaken >= TOTAL_SHOTS) {
            endGame();
        } else {
            startTurn();
        }
    }
}

function endGame() {
    currentState = STATE.GAME_OVER;
    gameOverScreen.classList.remove('hidden');
    gameOverScreen.classList.add('active');
    resultMessage.textContent = `Final Score: ${playerScore} - ${computerScore}`;
    if (playerScore > computerScore) {
        resultTitle.textContent = "YOU WIN!";
        resultTitle.style.color = "#22c55e";
    } else if (computerScore > playerScore) {
        resultTitle.textContent = "COMPUTER WINS!";
        resultTitle.style.color = "#ef4444";
    } else {
        resultTitle.textContent = "DRAW!";
        resultTitle.style.color = "#f59e0b";
    }
}

function drawCourt() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;

    // Floor
    ctx.beginPath();
    ctx.moveTo(0, canvas.height - GROUND_Y_OFFSET);
    ctx.lineTo(canvas.width, canvas.height - GROUND_Y_OFFSET);
    ctx.stroke();

    // Paint area (Trapezoid or rectangle)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.fillRect(canvas.width - 300, canvas.height - GROUND_Y_OFFSET, 300, 50); // Just a visual strip on floor
}

// Start loop
loop();

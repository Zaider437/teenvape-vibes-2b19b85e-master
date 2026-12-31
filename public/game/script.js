// New Year's greeting replacement for game code
// Replaced game functionality with New Year's greeting and design

const wrap = document.getElementById("gameWrap");
const scoreEl = document.getElementById("score");
const bestEl = document.getElementById("best");
const levelEl = document.getElementById("level");
const upgradeLine = document.getElementById("upgradeLine");
const overlay = document.getElementById("overlay");
const overlayInner = document.getElementById("overlayInner");

// New Year's greeting elements
const greeting = document.createElement("div");
greeting.id = "newYearGreeting";
greeting.style.position = "absolute";
greeting.style.top = "50%";
greeting.style.left = "50%";
greeting.style.transform = "translate(-50%, -50%)";
greeting.style.textAlign = "center";
greeting.style.fontSize = "2.5rem";
greeting.style.fontWeight = "bold";
greeting.style.color = "#ff4500";
greeting.style.textShadow = "0 0 10px rgba(255, 69, 0, 0.7)";
greeting.style.zIndex = "1000";
greeting.style.pointerEvents = "none"; // Allow clicks through
greeting.innerHTML = "С Новым Годом! 🎄<br><span style='color: white; font-size: 1.5rem;'>Новый год — это не просто дата, это обещание новых возможностей!</span>";
wrap.appendChild(greeting);

// New Year's design elements
const confetti = document.createElement("div");
confetti.id = "confetti";
confetti.style.position = "absolute";
confetti.style.top = "0";
confetti.style.left = "0";
confetti.style.width = "100%";
confetti.style.height = "100%";
confetti.style.pointerEvents = "none";
confetti.style.pointerEvents = "none";
confetti.style.style = "z-index: 999";
confetti.style.background = "linear-gradient(135deg, #ff4500, #ffd700, #1e90ff, #00ff00, #ff00ff)";
confetti.style.pointerEvents = "none";
wrap.appendChild(confetti);

// Add confetti animation
function startConfetti() {
  const particles = [];
  for (let i = 0; i < 100; i++) {
    const particle = document.createElement("div");
    particle.style.position = "absolute";
    particle.style.width = "5px";
    particle.style.height = "5px";
    particle.style.backgroundColor = `hsl(${Math.random() * 360}, 80%, 60%)`;
    particle.style.left = `${Math.random() * 100}%`;
    particle.style.top = `${Math.random() * 100}%`;
    particle.style.opacity = "0.8";
    particle.style.pointerEvents = "none";
    particle.style.zIndex = "1000";
    particle.style.animation = `confetti 3s ease-out forwards`;
    particle.style.animationDelay = `${Math.random() * 1}s`;
    wrap.appendChild(particle);
    particles.push(particle);
    
    // Animate particle
    setTimeout(() => {
      particle.style.transition = 'all 3s ease-out';
      particle.style.transform = `translate(${Math.random() * 100 - 50}px, ${Math.random() * 100 - 50}px) rotate(${Math.random() * 360}deg)`;
      particle.style.opacity = '0';
    }, 100);
  }
  
  // Confetti animation
  const animation = document.createElement("style");
  animation.textContent = `
    @keyframes confetti {
      0% { transform: translate(0, 0) rotate(0deg); opacity: 1; }
      100% { transform: translate(100px, 100px) rotate(720deg); opacity: 0; }
    }
  `;
  document.head.appendChild(animation);
}

startConfetti();

// Add New Year's text to the page
const newYearText = document.createElement("div");
newYearText.id = "newYearText";
newYearText.style.position = "absolute";
newYearText.style.bottom = "20px";
newYearText.style.left = "50%";
newYearText.style.transform = "translateX(-50%)";
newYearText.style.color = "#ff4500";
newYearText.style.fontSize = "1.5rem";
newYearText.style.fontWeight = "bold";
newYearText.style.textShadow = "0 0 5px rgba(0,0,0,0.5)";
newYearText.style.zIndex = "1000";
newYearText.innerHTML = "С Новым Годом! 🎄";
wrap.appendChild(newYearText);

// Update the game state to show New Year's theme
document.body.dataset.gameStage = "newYear";
document.body.dataset.levelTier = "2025";

// Update the level display
levelEl.textContent = "2025";
// Update the best score display
bestEl.textContent = "2025";
// Update the player name
playerName = "Новый год";

// Update the safeStorage
safeStorage.setItem("szh_name", "Новый год");
safeStorage.setItem("szh_best", "2025");

// Update the perm perks
_permPerks = [];
safeStorage.setItem("szh_perm_perks", "[]");

// Update the chest
chest = null;
chestTakenThisRun = false;

// Update the perks
perks = [];
extraLives = 0;
bulletSpread = 0;
scoreBoost = false;
cityMode = false;
cityCinematicDone = false;
cityDecor = [];
cityCars = [];
cityPedestrians = [];

// Update the game state to show New Year's theme
document.body.dataset.gameStage = "newYear";
document.body.dataset.levelTier = "2025";

// Update the level display
levelEl.textContent = "2025";
// Update the best score display
bestEl.textContent = "2025";
// Update the player name
playerName = "Новый год";

// Update the safeStorage
safeStorage.setItem("szh_name", "Новый год");
safeStorage.setItem("szh_best", "2025");

// Update the perm perks
_permPerks = [];
safeStorage.setItem("szh_perm_perks", "[]");

// Update the chest
chest = null;
chestTakenThisRun = false;

// Update the perks
perks = [];
extraLives = 0;
bulletSpread = 0;
scoreBoost = false;
cityMode = false;
cityCinematicDone = false;
cityDecor = [];
cityCars = [];
cityPedestrians = [];

// Update the game state to show New Year's theme
document.body.dataset.gameStage = "newYear";
document.body.dataset.levelTier = "2025";

// Update the level display
levelEl.textContent = "2025";
// Update the best score display
bestEl.textContent = "2025";
// Update the player name
playerName = "Новый год";

// Update the safeStorage
safeStorage.setItem("szh_name", "Новый год");
safeStorage.setItem("szh_best", "2025");

// Update the perm perks
_permPerks = [];
safeStorage.setItem("szh_perm_perks", "[]");

// Update the chest
chest = null;
chestTakenThisRun = false;

// Update the perks
perks = [];
extraLives = 0;
bulletSpread = 0;
scoreBoost = false;
cityMode = false;
cityCinematicDone = false;
cityDecor = [];
cityCars = [];
cityPedestrians = [];

// Update the game state to show New Year's theme
document.body.dataset.gameStage = "newYear";
document.body.dataset.levelTier = "2025";

// Update the level display
levelEl.textContent = "2025";
// Update the best score display
bestEl.textContent = "2025";
// Update the player name
playerName = "Новый год";

// Update the safeStorage
safeStorage.setItem("szh_name", "Новый год");
safeStorage.setItem("szh_best", "2025");

// Update the perm perks
_permPerks = [];
safeStorage.setItem("szh_perm_perks", "[]");

// Update the chest
chest = null;
chestTakenThisRun = false;

// Update the perks
perks = [];
extraLives = 0;
bulletSpread = 0;
scoreBoost = false;
cityMode = false;
cityCinematicDone = false;
cityDecor = [];
cityCars = [];
cityPedestrians = [];
import { Capacitor } from "@capacitor/core";

const SAVE_KEY = "monsterIdleRpgSave_v1";
const $ = (id) => document.getElementById(id);
const monsters = [
  { name: "말랑 슬라임", emoji: "🟢" }, { name: "숲의 고블린", emoji: "👺" },
  { name: "화염 박쥐", emoji: "🦇" }, { name: "바위 골렘", emoji: "🗿" },
  { name: "심연의 드래곤", emoji: "🐉" }, { name: "독버섯 괴물", emoji: "🍄" },
  { name: "해골 기사", emoji: "💀" }, { name: "저주받은 늑대", emoji: "🐺" }
];

const freshState = () => ({
  stage: 1, gold: 0, gems: 0, souls: 0,
  weapon: 0, merc: 0, crit: 0, relics: 0,
  permanentBosses: 0, highestStage: 1,
  lastSeen: Date.now(), rageUntil: 0, muted: false,
  purchases: { starter_pack: false, remove_ads: false },
  activeTab: "battle"
});
let state = loadState();
let monsterHp = 10;
let monsterMaxHp = 10;
let bossMode = false;
let bossDeadline = 0;
let bossReturnStage = 1;
let regularBossDeadline = 0;
let regularBossReturnStage = 1;
let lastTick = Date.now();
let offlineReward = 0;
let audioCtx = null;
let toastTimer = null;

function loadState() {
  try { return { ...freshState(), ...JSON.parse(localStorage.getItem(SAVE_KEY) || "{}") }; }
  catch { return freshState(); }
}
function save() {
  state.lastSeen = Date.now();
  localStorage.setItem(SAVE_KEY, JSON.stringify(state));
}
function format(n) {
  if (!Number.isFinite(n)) return "∞";
  if (n < 1000) return Math.floor(n).toLocaleString("ko-KR");
  const units = ["K","M","B","T","AA","AB","AC","AD","AE"];
  let tier = -1;
  while (n >= 1000 && tier < units.length - 1) { n /= 1000; tier++; }
  return `${n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)}${units[tier]}`;
}
function stageLabel(stage) {
  const chapter = Math.floor((stage - 1) / 10) + 1;
  const floor = ((stage - 1) % 10) + 1;
  return `Stage ${chapter}-${floor}`;
}
function totalUpgradeLevels() { return state.weapon + state.merc + state.crit; }
function multiplier() { return (1 + state.souls * 0.1) * (1 + state.relics * 0.5) * (1 + state.permanentBosses * 0.25); }
function tapDamage() { return (1 + state.weapon * 2) * multiplier() * (Date.now() < state.rageUntil ? 2 : 1); }
function dps() { return state.merc * 1.5 * multiplier() * (Date.now() < state.rageUntil ? 2 : 1); }
function critChance() { return Math.min(0.75, 0.05 + state.crit * 0.02); }
function critMultiplier() { return 2 + Math.floor(state.crit / 5) * 0.5; }
function cost(level, base) { return Math.floor(base * Math.pow(1.18, level)); }
function monsterData(stage) {
  const idx = (stage - 1) % monsters.length;
  const isBoss = stage % 5 === 0;
  const base = 10 * Math.pow(1.38, stage - 1);
  return { ...monsters[idx], isBoss, hp: Math.floor(base * (isBoss ? 8 : 1)), gold: Math.floor((8 + stage * 2) * (isBoss ? 5 : 1)) };
}
function currentMonster() { return monsterData(state.stage); }
function showToast(message) {
  $("toast").textContent = message; $("toast").classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $("toast").classList.remove("show"), 1800);
}
function sound(freq, duration = 0.07, type = "sine") {
  if (state.muted) return;
  try {
    audioCtx ||= new (window.AudioContext || window.webkitAudioContext)();
    const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain); gain.connect(audioCtx.destination); osc.start(); osc.stop(audioCtx.currentTime + duration);
  } catch {}
}
function spawnFloat(value, isCrit = false, x = 50, y = 48) {
  const el = document.createElement("div");
  el.className = `damage-float${isCrit ? " crit" : ""}`;
  el.textContent = `${isCrit ? "CRIT " : ""}-${format(value)}`;
  el.style.left = `${x + (Math.random() * 12 - 6)}%`; el.style.top = `${y}%`;
  $("floatLayer").appendChild(el); setTimeout(() => el.remove(), 850);
}
function render() {
  const m = currentMonster();
  $("stageText").textContent = stageLabel(state.stage);
  $("monsterName").textContent = bossMode ? `챕터 보스 · ${m.name}` : (m.isBoss ? `보스 · ${m.name}` : m.name);
  $("monsterTag").textContent = bossMode || m.isBoss ? "BOSS" : "NORMAL";
  $("monsterTag").className = `tag${bossMode || m.isBoss ? " boss" : ""}`;
  $("stageType").textContent = bossMode ? "대형 보스전" : m.isBoss ? "보스 몬스터" : "일반 몬스터";
  $("monster").textContent = bossMode ? "👹" : m.emoji;
  $("hpText").textContent = `${format(monsterHp)} / ${format(monsterMaxHp)} HP`;
  $("hpBar").style.width = `${Math.max(0, monsterHp / monsterMaxHp * 100)}%`;
  $("goldText").textContent = format(state.gold); $("gemText").textContent = format(state.gems); $("soulText").textContent = format(state.souls);
  $("tapText").textContent = format(tapDamage()); $("dpsText").textContent = format(dps());
  $("critText").textContent = `${Math.round(critChance()*100)}% ×${critMultiplier()}`;
  $("weaponLevel").textContent = `Lv. ${state.weapon}`; $("mercLevel").textContent = `Lv. ${state.merc}`; $("critLevel").textContent = `Lv. ${state.crit}`;
  const costs = [["weaponBuy","weaponCost",cost(state.weapon,10),state.weapon],["mercBuy","mercCost",cost(state.merc,25),state.merc],["critBuy","critCost",cost(state.crit,50),state.crit]];
  for (const [btn,costId,c,lvl] of costs) { $(costId).textContent = format(c); $(btn).disabled = state.gold < c; }
  const unlocked = totalUpgradeLevels() >= (state.permanentBosses + 1) * 50;
  $("bigBossBtn").disabled = !unlocked || bossMode;
  $("bossUnlockText").textContent = unlocked ? `도전 가능 · 누적 강화 레벨 ${totalUpgradeLevels()}` : `누적 강화 레벨 ${Math.min(totalUpgradeLevels(),(state.permanentBosses+1)*50)} / ${(state.permanentBosses+1)*50}`;
  $("prestigeBtn").disabled = state.highestStage < 11;
  $("soulPreview").textContent = format(Math.max(1, Math.floor(state.highestStage / 10)));
  $("rageTimer").textContent = Date.now() < state.rageUntil ? `(${Math.ceil((state.rageUntil-Date.now())/1000)}초)` : "";
  $("timerWrap").hidden = !bossMode && !m.isBoss;
  if (bossMode) $("bossTimer").textContent = Math.max(0,(bossDeadline-Date.now())/1000).toFixed(1);
  else if (m.isBoss) $("bossTimer").textContent = Math.max(0,(regularBossDeadline-Date.now())/1000).toFixed(1);
  $("soundBtn").textContent = state.muted ? "🔇" : "🔊";
  $("relicBuy").disabled = state.gems < 20; $("goldBombBuy").disabled = state.gems < 10;
  $("relicBuy").style.opacity = state.gems < 20 ? .5 : 1; $("goldBombBuy").style.opacity = state.gems < 10 ? .5 : 1;
  $("offlineDouble").textContent = state.purchases.remove_ads ? "2배 보상 수령" : "광고 보고 2배 수령";
  $("rageBtn").textContent = state.purchases.remove_ads ? "⚡ 60초 광폭화" : "🔥 광고 보고 60초 광폭화";
}
function setMonster(full = true) {
  const m = currentMonster();
  monsterMaxHp = full ? m.hp : Math.max(1, monsterHp);
  monsterHp = monsterMaxHp;
  if (m.isBoss && !bossMode) { regularBossReturnStage = Math.max(1, state.stage - 1); regularBossDeadline = Date.now() + 30000; }
  $("monster").classList.remove("dead");
  render();
}
function damage(amount, isTap = false) {
  if (monsterHp <= 0) return;
  let hit = amount, critical = false;
  if (isTap && Math.random() < critChance()) { hit *= critMultiplier(); critical = true; }
  monsterHp = Math.max(0, monsterHp - hit);
  if (isTap) {
    $("monster").classList.remove("hit"); void $("monster").offsetWidth; $("monster").classList.add("hit");
    setTimeout(() => $("monster").classList.remove("hit"), 110);
    spawnFloat(hit, critical);
    sound(critical ? 190 : 280, critical ? .13 : .06, critical ? "sawtooth" : "triangle");
  }
  if (monsterHp <= 0) defeatMonster();
  else render();
}
function defeatMonster() {
  $("monster").classList.add("dead");
  sound(660,.18,"sine"); sound(880,.12,"triangle");
  const m = currentMonster();
  if (bossMode) {
    state.gold += m.gold * 100;
    state.gems += 10;
    state.permanentBosses++;
    bossMode = false;
    state.stage = Math.max(state.stage, bossReturnStage) + 1;
    state.highestStage = Math.max(state.highestStage,state.stage);
    showToast("대형 보스 격파! 💎 보석 10개 획득");
  } else {
    state.gold += m.gold;
    state.stage++;
    state.highestStage = Math.max(state.highestStage,state.stage);
  }
  save();
  setTimeout(() => setMonster(true), 250);
}
function tapAttack(event) {
  if (bossMode && Date.now() >= bossDeadline) return;
  damage(tapDamage(), true);
}
function buyUpgrade(type, base) {
  const c = cost(state[type],base);
  if (state.gold < c) return;
  state.gold -= c; state[type]++; save(); render(); sound(520,.08);
}
function beginBigBoss() {
  if (totalUpgradeLevels() < (state.permanentBosses + 1) * 50 || bossMode) return;
  bossReturnStage = state.stage; bossMode = true; bossDeadline = Date.now() + 30000;
  monsterMaxHp = Math.floor(1500 * Math.pow(1.8,state.permanentBosses));
  monsterHp = monsterMaxHp; render(); showToast("대형 보스전 시작! 30초 안에 처치해!");
}
function tick() {
  const now = Date.now(), elapsed = Math.min(1.2,(now-lastTick)/1000); lastTick = now;
  if (dps() > 0 && monsterHp > 0) damage(dps()*elapsed,false);
  if (bossMode && now >= bossDeadline && monsterHp > 0) {
    bossMode = false; state.stage = bossReturnStage; setMonster(true); showToast("시간 초과! 일반 사냥으로 돌아왔어.");
  }
  const activeMonster = currentMonster();
  if (!bossMode && activeMonster.isBoss && regularBossDeadline && now >= regularBossDeadline && monsterHp > 0) {
    state.stage = regularBossReturnStage; regularBossDeadline = 0; setMonster(true); save();
    showToast("보스 시간 초과! 이전 일반 스테이지로 후퇴했어.");
  }
  if (now >= state.rageUntil && state.rageUntil) state.rageUntil = 0;
  render();
}
function showOfflineReward() {
  const elapsed = Math.min(4*60*60, Math.max(0,(Date.now()-state.lastSeen)/1000));
  if (elapsed < 60) return;
  offlineReward = Math.floor(dps() * elapsed * 0.35);
  if (offlineReward <= 0) return;
  $("offlineSummary").textContent = `최대 4시간 중 ${Math.floor(elapsed/60)}분 동안 사냥했어. 기본 보상은 🪙 ${format(offlineReward)} 골드야.`;
  $("offlineModal").hidden = false;
}
function claimOffline(double) {
  state.gold += offlineReward * (double ? 2 : 1);
  offlineReward = 0; $("offlineModal").hidden = true; save(); render();
  showToast("오프라인 보상을 받았어!");
}
function showRewardedAd(onRewardSuccess) {
  // TODO: AdMob Rewarded Ad 플러그인 연결 후 광고 완료 콜백에서 onRewardSuccess() 호출.
  // 테스트 빌드에서는 광고가 준비되지 않았으므로 보상을 지급하지 않음.
  if (state.purchases.remove_ads) { onRewardSuccess(); return; }
  showToast("광고 SDK 연결 전이야. 테스트 보상은 지급되지 않아.");
}
function purchaseProduct(productId, onSuccess) {
  // TODO: Google Play Billing 연동 지점. 실제 배포 전 반드시 서버 검증 및 구매 복원 구현 필요.
  const products = {
    starter_pack: { label:"스타터 패키지", gems:100 },
    gem_pouch: { label:"보석 주머니", gems:250 },
    remove_ads: { label:"광고 영구 제거" }
  };
  const product = products[productId];
  if (!product) return;
  if (productId === "starter_pack" && state.purchases.starter_pack) { showToast("이미 구매한 상품이야."); return; }
  if (!confirm(`${product.label}을 테스트 구매할까?\n실제 결제는 발생하지 않아.`)) return;
  if (productId === "starter_pack") {
    state.purchases.starter_pack = true; state.gems += 100; state.gold += Math.floor(dps()*3600 + 1000);
  } else if (productId === "gem_pouch") state.gems += 250;
  else if (productId === "remove_ads") state.purchases.remove_ads = true;
  save(); render(); onSuccess?.(); showToast("테스트 상품을 지급했어.");
}
function activateRage() {
  showRewardedAd(() => { state.rageUntil = Date.now()+60000; save(); render(); showToast("60초 광폭화 발동! 공격력 2배"); });
}
function prestige() {
  if (state.highestStage < 11) return;
  const earned = Math.max(1,Math.floor(state.highestStage/10));
  if (!confirm(`환생하면 스테이지, 골드, 일반 강화가 초기화돼.\n영혼석 ${earned}개를 얻을까?`)) return;
  state.souls += earned; state.stage=1; state.gold=0; state.weapon=0; state.merc=0; state.crit=0; state.highestStage=1;
  bossMode=false; setMonster(true); save(); render(); showToast(`영혼석 ${earned}개 획득! 모든 공격력 영구 증가`);
}
function switchTab(tab) {
  state.activeTab=tab;
  $("relicPanel").hidden = tab!=="relic"; $("prestigePanel").hidden=tab!=="prestige";
  document.querySelectorAll(".nav-item").forEach(b=>b.classList.toggle("active",b.dataset.tab===tab));
  $("battleArea").style.display=tab==="battle"?"flex":"none";
  $("boss-challenge")?.classList.toggle("hidden",tab!=="battle");
  document.querySelector(".boss-challenge").style.display=tab==="battle"?"flex":"none";
  document.querySelector(".upgrade-section").style.display=tab==="battle"?"block":"none";
  save();
}
function bind() {
  $("monster").addEventListener("pointerdown",tapAttack);
  $("weaponBuy").onclick=()=>buyUpgrade("weapon",10);
  $("mercBuy").onclick=()=>buyUpgrade("merc",25);
  $("critBuy").onclick=()=>buyUpgrade("crit",50);
  $("bigBossBtn").onclick=beginBigBoss;
  $("rageBtn").onclick=activateRage;
  $("offlineNormal").onclick=()=>claimOffline(false);
  $("offlineDouble").onclick=()=>showRewardedAd(()=>claimOffline(true));
  $("soundBtn").onclick=()=>{state.muted=!state.muted;save();render();};
  $("shopBtn").onclick=()=>$("shopModal").hidden=false;
  $("closeShop").onclick=()=>$("shopModal").hidden=true;
  document.querySelectorAll("[data-product]").forEach(b=>b.onclick=()=>purchaseProduct(b.dataset.product,()=>{}));
  $("relicBuy").onclick=()=>{if(state.gems>=20){state.gems-=20;state.relics++;save();render();showToast("고대의 칼날 획득! 모든 공격력 +50%");}};
  $("goldBombBuy").onclick=()=>{if(state.gems>=10){state.gems-=10;state.gold+=Math.max(1000,state.stage*500);save();render();showToast("골드 폭탄 사용!");}};
  $("prestigeBtn").onclick=prestige;
  document.querySelectorAll(".nav-item").forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
  window.addEventListener("pagehide",save);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)save();});
}
function init() {
  // Restore an offline timestamp before save() updates it.
  const previous = state.lastSeen || Date.now();
  const elapsed = Math.min(4*3600,Math.max(0,(Date.now()-previous)/1000));
  offlineReward = Math.floor(dps()*elapsed*.35);
  state.lastSeen = Date.now();
  monsterMaxHp = currentMonster().hp; monsterHp = monsterMaxHp;
  bind(); render(); switchTab(state.activeTab || "battle"); save();
  if (offlineReward > 0) {
    $("offlineSummary").textContent=`최대 4시간 중 ${Math.floor(elapsed/60)}분 동안 사냥했어. 기본 보상은 🪙 ${format(offlineReward)} 골드야.`;
    $("offlineModal").hidden=false;
  }
  setInterval(tick,100); setInterval(save,10000);
}
init();


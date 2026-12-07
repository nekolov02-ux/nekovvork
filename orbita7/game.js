"use strict";

const $ = selector => document.querySelector(selector);
const all = selector => [...document.querySelectorAll(selector)];
const scene = $("#scene");
const controls = $("#controls");
const modules = {
  reactor: ["Энергоблок", "Резервный контур добавляет 10 кВт к общей мощности. Отключай второстепенные системы, чтобы освободить питание для антенны."],
  life: ["Жилой модуль", "При мощности от 25 кВт кислород восстанавливается. Перегрузка сети уменьшает подачу, пока не снизится суммарное потребление."],
  lab: ["Лаборатория", "Научное оборудование расходует 15 кВт. Его можно временно отключить и отдать освободившуюся мощность антенне."],
  relay: ["Антенна", "Подай 25 кВт и настрой частоту по индикатору сигнала. Затем отправь пакет телеметрии на Землю."]
};
const modes = {
  normal: {time: 480, capacity: 45, air: 88, band: 76, reach: 22},
  storm: {time: 300, capacity: 40, air: 69, band: 39, reach: 12}
};
let mode = "normal";
let selected = "reactor";
let sound = false;
let audio;
let state;

function fresh() {
  const settings = modes[mode];
  return {status: "ready", time: settings.time, life: 20, air: settings.air, backup: false, lab: true, relay: false, band: 54, log: []};
}

const active = () => state.status === "running";
const load = () => state.life + (state.lab ? 15 : 0) + (state.relay ? 25 : 0);
const capacity = () => modes[mode].capacity + (state.backup ? 10 : 0);
const overloaded = () => load() > capacity();
const safe = () => state.life >= 25 && !overloaded();
const signal = () => {
  if (!state.relay || overloaded()) return 0;
  const settings = modes[mode];
  return Math.max(0, Math.round(100 * (1 - Math.abs(state.band - settings.band) / settings.reach)));
};
const canSend = () => state.backup && safe() && signal() >= 92;
const stamp = seconds => [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, "0")).join(":");

function beep(frequency = 480) {
  if (!sound) return;
  try {
    audio ??= new AudioContext();
    audio.resume().catch(() => {});
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    volume.gain.setValueAtTime(.055, audio.currentTime);
    volume.gain.exponentialRampToValueAtTime(.001, audio.currentTime + .17);
    tone.frequency.value = frequency;
    tone.connect(volume).connect(audio.destination);
    tone.start();
    tone.stop(audio.currentTime + .17);
  } catch {
    // Sound is optional on devices without the Web Audio API.
  }
}

function log(message) {
  state.log.unshift({time: stamp(modes[mode].time - state.time), message});
  showEvents($("#latest"), state.log.slice(0, 3));
}
function showEvents(list, entries) {
  list.replaceChildren(...entries.map(entry => {
    const row = document.createElement("li");
    const time = document.createElement("time");
    time.textContent = entry.time;
    const message = document.createElement("span");
    message.textContent = entry.message;
    row.append(time, message);
    return row;
  }));
}

function update() {
  const complete = state.status === "won";
  const failed = state.status === "lost";
  const ready = state.status === "ready";
  const goals = {energy: state.backup, air: safe(), radio: complete};
  for (const [goal, done] of Object.entries(goals)) {
    const element = $(`[data-goal="${goal}"]`);
    element.classList.toggle("done", done);
    element.setAttribute("aria-label", element.innerText + (done ? ". Выполнено" : ". Ожидается"));
  }
  $("#count").textContent = Object.values(goals).filter(Boolean).length + " / 3";
  $("#clock").textContent = stamp(state.time);
  $("#clockLabel").textContent = ready ? "Отсчёт начнётся с запуском" : complete ? "Смена завершена" : failed ? "Смена прервана" : "Смена идёт";
  $("#topStatus span").textContent = complete ? "Связь восстановлена" : "Связь потеряна";
  $("#topStatus").classList.toggle("good", complete);
  document.body.classList.toggle("in-mission", !ready);
  $("#mobileHud").hidden = ready;
  $("#hudTime").textContent = stamp(state.time);
  $("#hudTime").classList.toggle("is-danger", state.time <= 30 && !complete);
  $("#hudPower").textContent = load() + " / " + capacity();
  $("#hudPower").classList.toggle("is-danger", overloaded());
  $("#hudAir").textContent = Math.floor(state.air) + "%";
  $("#hudAir").classList.toggle("is-danger", state.air < 45);
  $("#hudAir").classList.toggle("is-good", safe() && state.air >= 45);
  $("#hudSignal").textContent = signal() + "%";
  $("#hudSignal").classList.toggle("is-good", signal() >= 92);
  $("#start").hidden = !ready;
  $("#reset").hidden = ready;
  for (const button of all("[data-mode]")) {
    button.disabled = !ready;
    button.setAttribute("aria-pressed", String(button.dataset.mode === mode));
  }
  $("#energyText").innerHTML = `${load()} / ${capacity()} <small>кВт</small>`;
  $("#airText").textContent = Math.floor(state.air) + "%";
  $("#radioText").textContent = signal() + "%";
  const metrics = [["energy", load() / capacity() * 100, overloaded(), state.backup], ["air", state.air, state.air < 45, safe()], ["radio", signal(), false, signal() >= 92]];
  for (const [name, percent, warning, okay] of metrics) {
    const bar = $("#" + name + "Bar");
    bar.style.width = Math.min(100, percent) + "%";
    bar.classList.toggle("red", warning);
    bar.classList.toggle("green", okay && !warning);
  }
  for (const [part, okay] of Object.entries({reactor: state.backup, life: safe(), lab: state.lab, relay: signal() >= 92})) {
    $(`.node[data-module="${part}"]`).classList.toggle("ok", okay);
  }
  $(".node[data-module=relay]").classList.toggle("alarm", signal() < 92);
  for (const button of all("[data-control]")) {
    button.disabled = !active() || (button.id === "send" && !canSend());
  }
  if ($("#lifeValue")) $("#lifeValue").value = state.life + " кВт";
  if ($("#bandValue")) $("#bandValue").value = (141 + state.band / 100).toFixed(2).replace(".", ",") + " МГц";
  if ($("#reserve")) $("#reserve").textContent = state.backup ? "Отключить резерв · −10 кВт" : "Подключить резерв · +10 кВт";
  if ($("#labSwitch")) $("#labSwitch").textContent = state.lab ? "Отключить лабораторию · −15 кВт" : "Включить лабораторию · +15 кВт";
  if ($("#relaySwitch")) $("#relaySwitch").textContent = state.relay ? "Отключить антенну · −25 кВт" : "Запитать антенну · +25 кВт";
  if ($("#hint")) {
    $("#hint").textContent = ready ? "Управление откроется после запуска смены." : !active() ? "Смена завершена." : overloaded() ? "Перегрузка. Снизь потребление в других отсеках." : selected === "relay" ? relayHint() : selected === "life" ? (safe() ? "Подача кислорода стабильна." : "Увеличь мощность до 25 кВт.") : "Изменения отражаются в телеметрии.";
  }
  drawCutaway();
  drawWave();
}
function relayHint() {
  if (!state.relay) return "Подай питание на антенну.";
  if (!state.backup || !safe()) return "Для передачи нужны резервный контур и стабильный кислород.";
  if (canSend()) return "Канал открыт. Можно передавать пакет.";
  const settings = modes[mode];
  const direction = state.band < settings.band ? "повысь" : "понизь";
  return `Сигнал ${signal()}%. Плавно ${direction} частоту до 92% сигнала.`;
}

function renderControls() {
  const [name, description] = modules[selected];
  $("#moduleTag").textContent = name.toUpperCase();
  const buttons = {
    reactor: '<button class="primary" data-control id="reserve"></button>',
    life: `<label for="lifeRange">Мощность кислорода <output id="lifeValue" for="lifeRange"></output></label><input id="lifeRange" data-control type="range" min="10" max="35" step="5" value="${state.life}">`,
    lab: '<button class="primary" data-control id="labSwitch"></button>',
    relay: `<button class="quiet" data-control id="relaySwitch"></button><label for="bandRange">Частота <output id="bandValue" for="bandRange"></output></label><div class="tuning"><button class="quiet fine-tune" data-control data-band-step="-1" aria-label="Понизить частоту">−</button><input id="bandRange" data-control type="range" min="0" max="100" value="${state.band}"><button class="quiet fine-tune" data-control data-band-step="1" aria-label="Повысить частоту">+</button></div><canvas class="wave" id="wave" aria-hidden="true"></canvas><button class="primary" data-control id="send">Передать телеметрию</button>`
  };
  controls.innerHTML = `<div><h2>${name}</h2><p>${description}</p></div><div class="control">${buttons[selected]}<small id="hint"></small></div>`;
  update();
}
function selectModule(name, scroll = false) {
  selected = name;
  for (const button of all("[data-module]")) button.setAttribute("aria-pressed", String(button.dataset.module === name));
  renderControls();
  if (scroll) {
    scrollToPanel($("#console"), matchMedia("(max-width:760px)").matches ? "start" : "nearest");
  }
}
function scrollToPanel(panel, block = "start") {
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  panel.scrollIntoView({behavior, block});
}
function selectView(view) {
  scene.classList.toggle("cross", view === "cross");
  for (const button of all("[data-view]")) button.setAttribute("aria-pressed", String(button.dataset.view === view));
  drawCutaway();
}
function restart() {
  state = fresh();
  showEvents($("#latest"), [{time: "00:00", message: "Ожидание запуска смены."}]);
  selectModule("reactor");
}
function start() {
  state.status = "running";
  log(mode === "normal" ? "Смена началась. Связь с Землёй прервана." : "Магнитный шторм. Мощность сети ограничена.");
  beep();
  selectModule("reactor");
  $("#announcement").textContent = "Смена началась. Открой энергоблок и подключи резерв.";
  if (matchMedia("(max-width:760px)").matches) scrollToPanel($("#station"));
}
function openDialog(kind) {
  const dialog = $("#dialog");
  const content = $("#dialogBody");
  if (kind === "help") {
    content.innerHTML = '<p class="eyebrow">ПЕРЕД СМЕНОЙ</p><h2>Инструктаж</h2><ol><li>Выбери сценарий и начни смену. В шторме меньше времени и мощности.</li><li>Нажми на узел станции или открой отсек кнопкой под изображением. Клавиши 1–4 тоже переключают отсеки.</li><li>Подключи резерв и подай на кислород не менее 25 кВт. Если мощности не хватает, отключи лабораторию.</li><li>Запитай антенну и двигай ползунок частоты. При сигнале от 92% отправь телеметрию.</li></ol><p>Инструктаж и журнал приостанавливают отсчёт.</p>';
  } else if (kind === "reset") {
    content.innerHTML = '<h2>Начать смену заново?</h2><p>Текущая попытка завершится, а журнал очистится.</p><button class="primary" id="confirmReset">Сбросить смену</button>';
    $("#confirmReset").onclick = () => { dialog.close(); restart(); $("#start").focus(); };
  } else {
    const title = kind === "won" ? "Связь восстановлена" : kind === "lost" ? "Смена прервана" : "Журнал смены";
    const details = kind === "won" ? `Земля приняла телеметрию. Осталось ${stamp(state.time)} до радиотени. Запас кислорода — ${Math.floor(state.air)}%.` : kind === "lost" ? (state.time === 0 ? "Станция вошла в радиотень до отправки телеметрии." : "Запас кислорода закончился.") : "Действия от последних к первым.";
    content.innerHTML = `<p class="eyebrow">ОРБИТА–7</p><h2>${title}</h2><p>${details}</p><ul class="events" id="fullLog"></ul>`;
    showEvents($("#fullLog"), state.log.length ? state.log : [{time: "00:00", message: "Действий пока нет."}]);
  }
  if (!dialog.open) dialog.showModal();
}
function finish(result, message) {
  state.status = result;
  log(message);
  update();
  beep(result === "won" ? 880 : 195);
  openDialog(result);
}

const diagram = document.createElement("canvas");
$(".wiring").append(diagram);
function canvasContext(canvas) {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(devicePixelRatio || 1, 2);
  if (!rect.width || !rect.height) return null;
  canvas.width = Math.round(rect.width * ratio);
  canvas.height = Math.round(rect.height * ratio);
  const ctx = canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  return {ctx, width: rect.width, height: rect.height};
}
function drawCutaway() {
  if (!scene.classList.contains("cross")) return;
  const dimensions = canvasContext(diagram);
  if (!dimensions) return;
  const {ctx, width: w, height: h} = dimensions;
  const centers = [.15, .38, .62, .85];
  const states = [state.backup, safe(), state.lab && !overloaded(), state.relay && !overloaded()];
  const y = h * .49;
  ctx.lineWidth = 1;
  ctx.strokeStyle = overloaded() ? "#f98b77" : "#6f9c8b";
  ctx.fillStyle = "#182b27";
  ctx.fillRect(w * .05, y - 10, w * .9, 20);
  ctx.strokeRect(w * .05, y - 10, w * .9, 20);
  for (let i = 0; i < 4; i++) {
    const x = w * centers[i];
    const box = w * .186;
    const tall = Math.min(114, h * .4);
    const top = y - tall / 2;
    const ink = states[i] ? "#93dbbc" : "#bd8f65";
    ctx.strokeStyle = ink;
    ctx.fillStyle = "#142323";
    ctx.beginPath();
    ctx.roundRect(x - box / 2, top, box, tall, 7);
    ctx.fill();
    ctx.stroke();
    ctx.save();
    ctx.globalAlpha = .47;
    ctx.setLineDash([3, 3]);
    ctx.strokeRect(x - box / 2 + 5, top + 5, box - 10, tall - 10);
    ctx.restore();
    for (let line = 0; line < 5; line++) {
      const px = x - box * .38 + box * .19 * line;
      ctx.fillStyle = ink;
      ctx.globalAlpha = (line + 3) * .095;
      ctx.fillRect(px, y + tall * .15, box * .12, tall * .16);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = ink;
    ctx.font = "11px monospace";
    ctx.textAlign = "center";
    ctx.fillText(["КОНТУР", "O₂", "НАУКА", "РАДИО"][i], x, y + tall / 2 + 18);
  }
}
function drawWave() {
  const wave = $("#wave");
  if (!wave) return;
  const dimensions = canvasContext(wave);
  if (!dimensions) return;
  const {ctx, width, height} = dimensions;
  const strength = signal() / 100;
  ctx.beginPath();
  ctx.strokeStyle = strength >= .92 ? "#99d9b6" : "#f6bf66";
  ctx.lineWidth = 1.4;
  for (let x = 0; x < width; x++) {
    const envelope = Math.exp(-Math.pow((x - width / 2) / (width * .23), 2));
    const y = height / 2 + Math.sin(x * .21) * (2 + strength * 9) * envelope * Number(state.relay && !overloaded());
    if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

for (const button of all("[data-mode]")) button.onclick = () => {
  mode = button.dataset.mode;
  restart();
};
for (const button of all("[data-view]")) button.onclick = () => selectView(button.dataset.view);
for (const button of all("[data-module]")) button.onclick = () => { selectModule(button.dataset.module, true); beep(340); };
$("#start").onclick = start;
$("#reset").onclick = () => openDialog("reset");
$("#help").onclick = () => openDialog("help");
$("#logOpen").onclick = () => openDialog("log");
$("#backToStation").onclick = () => {
  $(`.module-nav [data-module="${selected}"]`).focus({preventScroll:true});
  scrollToPanel($("#station"));
};
$("#sound").onclick = event => {
  sound = !sound;
  event.currentTarget.setAttribute("aria-pressed", String(sound));
  const label = sound ? "Выключить звук" : "Включить звук";
  event.currentTarget.setAttribute("aria-label", label);
  event.currentTarget.title = label;
  beep();
};
controls.addEventListener("click", event => {
  const id = event.target.id;
  if (!active()) return;
  const bandStep = event.target.dataset.bandStep;
  if (bandStep) {
    const range = $("#bandRange");
    const wasReady = signal() >= 92;
    state.band = Math.max(0, Math.min(100, state.band + Number(bandStep)));
    range.value = state.band;
    if (!wasReady && signal() >= 92) log(`Антенна настроена. Сигнал: ${signal()}%.`);
    update();
    return;
  }
  if (id === "send" && canSend()) {
    finish("won", "Пакет принят наземным центром. Связь восстановлена.");
    return;
  }
  const action = {
    reserve: ["backup", "Резерв подключён.", "Резерв отключён."],
    labSwitch: ["lab", "Лаборатория включена.", "Лаборатория отключена. Освобождено 15 кВт."],
    relaySwitch: ["relay", "Антенна запитана.", "Питание антенны отключено."]
  }[id];
  if (!action) return;
  const [key, on, off] = action;
  state[key] = !state[key];
  log(state[key] ? on : off);
  if (overloaded()) log("Центральная шина перегружена.");
  beep(overloaded() ? 200 : 550);
  update();
});
controls.addEventListener("input", event => {
  if (event.target.id === "lifeRange") state.life = Number(event.target.value);
  if (event.target.id === "bandRange") state.band = Number(event.target.value);
  update();
});
controls.addEventListener("change", event => {
  if (event.target.id === "lifeRange") log(`Кислородный контур: ${state.life} кВт.`);
  if (event.target.id === "bandRange") log(`Частота изменена. Сигнал: ${signal()}%.`);
});
document.addEventListener("keydown", event => {
  if ($("#dialog").open || event.target.matches("input, textarea, select, [contenteditable]") || event.altKey || event.ctrlKey || event.metaKey) return;
  const name = Object.keys(modules)[Number(event.key) - 1];
  if (name) selectModule(name, true);
});
new ResizeObserver(() => { drawCutaway(); drawWave(); }).observe(scene);
setInterval(() => {
  if (!active() || $("#dialog").open || document.hidden) return;
  state.time--;
  state.air = Math.max(0, Math.min(100, state.air + (safe() ? .19 : overloaded() ? -.34 : -.16)));
  if (!state.time || !state.air) {
    finish("lost", !state.time ? "Станция вошла в радиотень." : "Кислород исчерпан.");
  } else {
    update();
  }
}, 1000);

restart();

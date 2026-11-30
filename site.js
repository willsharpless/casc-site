"use strict";

const byId = (id) => document.getElementById(id);

const overview = byId("overview-video");
const overviewPlay = document.querySelector(".hero-play");

overview.controls = false;
overviewPlay.hidden = false;
overviewPlay.addEventListener("click", async () => {
  overview.controls = true;
  overviewPlay.hidden = true;
  overview.focus();
  try {
    await overview.play();
  } catch {
    overview.controls = true;
  }
});

const methodDescriptions = {
  read: "The action expert and CASC read the same set of keys and values across the vision-language model’s layers. The action expert uses them to generate paths, while the critic uses them to predict safety margins.",
  monitor: "Before a trajectory is drawn, the critic predicts the distribution of safety margins for each check. Its outputs describe how often and how severely the policy might fail in this scene at 1, 3, and 6 seconds.",
  filter: "Once the action expert proposes candidate paths, a second head estimates each path’s joint safety margin. CASC selects the path with the highest predicted joint margin.",
};
const methodButtons = [...document.querySelectorAll("[data-method]")];

for (const button of methodButtons) {
  button.addEventListener("click", () => {
    for (const item of methodButtons) item.setAttribute("aria-pressed", String(item === button));
    byId("method-detail").textContent = methodDescriptions[button.dataset.method];
  });
}

const outcomes = {
  "safe-selected": "CASC chose a passing path",
  "no-safe": "All six paths failed a check",
  "unsafe-selected": "CASC chose a failing path",
};
const colors = { human: "#80afff", safe: "#5ae7a6", fail: "#ff7e7c", selected: "#ffca37", unavailable: "#cbd6e9" };
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const gallery = byId("scene-grid");
const showScenes = byId("show-scenes");
const dialog = byId("scene-dialog");
const sceneVideo = byId("scene-video");
const replayView = byId("replay-view");
const inspectView = byId("inspect-view");
const drawGrid = byId("draw-grid");
const violationSelect = byId("violation-select");
const dialogTabs = [...document.querySelectorAll("[data-view]")];
const views = [
  { key: "camera", image: byId("front-view"), canvas: byId("front-overlay") },
  { key: "bev", image: byId("bev-view"), canvas: byId("bev-overlay") },
];
const figureDialog = byId("figure-dialog");
const figureStage = byId("figure-stage");
const figureImage = byId("figure-image");
const figureCanvas = byId("figure-canvas");
const figureZoom = byId("figure-zoom");

let sceneData;
let activeScene;
let activeDraw;
let previousCard;
let figureTrigger;

function setFigureZoom(expanded) {
  figureStage.classList.toggle("actual-size", expanded);
  figureStage.tabIndex = expanded ? 0 : -1;
  figureStage.scrollTo(0, 0);
  figureZoom.setAttribute("aria-pressed", String(expanded));
  figureZoom.textContent = expanded ? "Fit to screen" : "Actual size";
}

function showFigure(title, trigger) {
  figureTrigger = trigger;
  byId("figure-title").textContent = title;
  setFigureZoom(false);
  figureDialog.showModal();
  document.body.classList.add("figure-open");
}

for (const link of document.querySelectorAll("[data-figure-title]")) {
  link.addEventListener("click", (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    figureImage.alt = link.querySelector("img").alt;
    figureImage.src = link.href;
    figureImage.hidden = false;
    showFigure(link.dataset.figureTitle, link);
  });
}

for (const button of document.querySelectorAll("[data-expand-view]")) {
  button.addEventListener("click", async () => {
    const { key, image } = views.find((view) => view.key === button.dataset.expandView);
    await image.decode().catch(() => {});
    if (!image.naturalWidth || !dialog.open || figureDialog.open) return;
    const title = key === "camera" ? "Front camera" : "Bird’s-eye view at 4.8 s";
    figureCanvas.width = image.naturalWidth;
    figureCanvas.height = image.naturalHeight;
    figureCanvas.setAttribute("aria-label", title + " with candidate paths and selected violation marker");
    const context = figureCanvas.getContext("2d");
    context.drawImage(image, 0, 0);
    paintPaths(context, key, figureCanvas.width, figureCanvas.height, Math.max(1, figureCanvas.width / 480));
    figureCanvas.hidden = false;
    showFigure(title, button);
  });
}

figureZoom.addEventListener("click", () => setFigureZoom(figureZoom.getAttribute("aria-pressed") === "false"));
figureDialog.addEventListener("click", (event) => {
  if (event.target !== figureDialog) return;
  const { left, right, top, bottom } = figureDialog.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) figureDialog.close();
});
figureDialog.addEventListener("close", () => {
  document.body.classList.remove("figure-open");
  figureImage.hidden = true;
  figureImage.removeAttribute("src");
  figureCanvas.hidden = true;
  figureTrigger?.focus({ preventScroll: true });
});

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function signed(value) {
  if (!Number.isFinite(value)) return "—";
  if (value === 0) return "0.00";
  const magnitude = Math.abs(value);
  const digits = magnitude < .005 ? 3 : 2;
  return (value < 0 ? "−" : "+") + magnitude.toFixed(digits);
}

function drawOutcome(draw) {
  if (draw.safe === true) return "Passes all checks";
  if (draw.safe === false) return "Violates a check";
  return "Margin unresolved";
}

function renderGallery(sceneList) {
  const cards = sceneList.map((scene) => {
    const card = element("article", "scene-card");
    const cover = element("img");
    cover.src = scene.poster;
    cover.alt = "";
    cover.loading = "lazy";
    const status = element("span", "outcome-pill", outcomes[scene.outcome]);
    status.dataset.outcome = scene.outcome;
    const content = element("div", "scene-card-content");
    const title = element("h3", "", scene.title);
    const count = scene.draws.filter((draw) => draw.safe === true).length;
    const label = element("span", "scene-card-label", `${count} of ${scene.draws.length} paths pass all checks`);
    const open = element("button", "", "Open scene");
    open.type = "button";
    open.setAttribute("aria-label", `Open scene: ${scene.title}`);
    open.setAttribute("aria-haspopup", "dialog");
    open.addEventListener("click", () => openScene(scene, open));
    content.append(title, label, open);
    card.append(cover, status, content);
    return card;
  });
  gallery.replaceChildren(...cards);
}

function playMedia(video) {
  video.play().catch(() => {
    video.controls = true;
  });
}

function openScene(scene, trigger) {
  activeScene = scene;
  previousCard = trigger;
  byId("scene-title").textContent = scene.title;
  byId("scene-summary").textContent = scene.summary;
  sceneVideo.poster = scene.poster;
  sceneVideo.src = scene.video;
  sceneVideo.loop = !reducedMotion.matches;
  byId("scene-download-mp4").href = scene.video;
  const gif = byId("scene-download-gif");
  gif.hidden = !scene.gif;
  if (scene.gif) gif.href = scene.gif;

  views[0].image.src = scene.front;
  views[1].image.src = scene.bev;
  const ranked = [...scene.draws].sort((a, b) => b.predicted - a.predicted || a.id - b.id);
  drawGrid.replaceChildren(...ranked.map(createDrawButton));
  const firstFailing = ranked.find((draw) => draw.safe === false && draw.events?.length);
  selectDraw(firstFailing ?? ranked.find((draw) => draw.id === scene.chosen) ?? ranked[0]);

  setSceneView("replay");
  document.body.classList.add("scene-open");
  dialog.showModal();
  if (!reducedMotion.matches) playMedia(sceneVideo);
}

function createDrawButton(draw) {
  const button = element("button", "draw-button");
  button.type = "button";
  button.dataset.safe = draw.safe;
  button.dataset.draw = draw.id;
  const title = element("strong", "", `Draw ${draw.id}`);
  const status = element("small", "draw-result", drawOutcome(draw));
  const scores = element("small", "draw-scores", `Pred ${signed(draw.predicted)} · Eval ${signed(draw.actual)}`);
  button.append(title, status, scores);
  if (draw.id === activeScene.chosen) button.append(element("small", "choice-label", "CASC choice"));
  button.addEventListener("click", () => selectDraw(draw));
  return button;
}

function setSceneView(mode) {
  replayView.hidden = mode !== "replay";
  inspectView.hidden = mode !== "inspect";
  for (const button of dialogTabs) button.setAttribute("aria-pressed", String(button.dataset.view === mode));
  if (mode === "inspect") {
    sceneVideo.pause();
    renderOverlays();
  } else if (dialog.open && !reducedMotion.matches) {
    playMedia(sceneVideo);
  }
}

function predicatePill(key, label) {
  const pill = element("span", "predicate-pill", label.toLowerCase());
  pill.dataset.predicate = key;
  return pill;
}

function selectDraw(draw) {
  activeDraw = draw;
  for (const button of drawGrid.children) {
    button.setAttribute("aria-pressed", String(button.dataset.draw === String(draw.id)));
  }
  const items = (draw.events ?? []).map((event, index) => {
    const option = element("option", "", `${event.label.toLowerCase()} · ${event.time.toFixed(1)} s`);
    option.value = index;
    option.dataset.predicate = event.predicate;
    return option;
  });
  violationSelect.disabled = items.length === 0;
  violationSelect.replaceChildren(...(items.length ? items : [element("option", "", "No violation location")]));

  byId("margin-list").replaceChildren(...sceneData.predicates.map((predicate, index) => {
    const value = draw.margins[index];
    const row = element("li", !Number.isFinite(value) ? "unavailable" : value < 0 ? "negative" : "");
    row.append(predicatePill(predicate.key, predicate.label), element("strong", "", signed(value)));
    return row;
  }));
  showInspection();
}

function getEvent() {
  return activeDraw?.events?.[violationSelect.value];
}

function isDrawable(point) {
  return Array.isArray(point) && Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function onScreen(point) {
  return isDrawable(point) && point.every((coordinate) => coordinate >= 0 && coordinate <= 1);
}

function showInspection() {
  const summary = byId("inspection-summary");
  const event = getEvent();
  const prefix = `Draw ${activeDraw.id}${activeDraw.id === activeScene.chosen ? " (CASC choice)" : ""}.`;
  if (event) {
    violationSelect.dataset.predicate = event.predicate;
    const locations = [];
    if (onScreen(event.camera)) locations.push("front camera");
    if (onScreen(event.bev)) locations.push("bird’s-eye view");
    const marker = locations.length ? ` Marker shown in ${locations.join(" and ")}.` : " The point is outside the displayed views.";
    summary.replaceChildren(`${prefix} First `, predicatePill(event.predicate, event.label),
      ` violation at ${event.time.toFixed(1)} s, with evaluated margin ${signed(event.margin)}.${marker}`);
  } else {
    delete violationSelect.dataset.predicate;
    const detail = activeDraw.safe === true ? "Passes all eight checks over the 6 s horizon."
      : activeDraw.safe === false ? "Violates a check. This draw has no displayed violation locations."
        : "The evaluated status of this draw is unresolved.";
    summary.textContent = `${prefix} ${detail}`;
  }
  renderOverlays();
}

function pathColor(draw) {
  if (draw.safe === true) return colors.safe;
  if (draw.safe === false) return colors.fail;
  return colors.unavailable;
}

function strokePath(context, points, width, height, strokeWidth, color, opacity, dash = []) {
  if (!points?.length) return;
  context.beginPath();
  let start = true;
  for (const point of points) {
    if (!isDrawable(point)) {
      start = true;
      continue;
    }
    const method = start ? "moveTo" : "lineTo";
    context[method](point[0] * width, point[1] * height);
    start = false;
  }
  context.lineWidth = strokeWidth;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.globalAlpha = opacity;
  context.strokeStyle = color;
  context.setLineDash(dash);
  context.stroke();
  context.globalAlpha = 1;
  context.setLineDash([]);
}

function drawEvent(context, point, width, height, scale) {
  if (!onScreen(point)) return;
  const [x, y] = [point[0] * width, point[1] * height];
  context.beginPath();
  context.arc(x, y, 8 * scale, 0, 2 * Math.PI);
  context.fillStyle = "#172032";
  context.fill();
  context.lineWidth = 2 * scale;
  context.strokeStyle = "#fff";
  context.stroke();
  context.beginPath();
  context.arc(x, y, 4 * scale, 0, 2 * Math.PI);
  context.fillStyle = "#ffbc85";
  context.fill();
}

function paintPaths(context, key, width, height, scale) {
  const chosen = activeScene.draws.find((draw) => draw.id === activeScene.chosen);
  const event = getEvent();
  strokePath(context, activeScene.human?.[key], width, height, 2.5 * scale, colors.human, .7);
  for (const draw of activeScene.draws) {
    if (draw !== activeDraw) strokePath(context, draw[key], width, height, 2.3 * scale, pathColor(draw), .44);
  }
  strokePath(context, activeDraw[key], width, height, 6.4 * scale, "#111a2c", .88);
  strokePath(context, activeDraw[key], width, height, 4.5 * scale, pathColor(activeDraw), .98);
  if (chosen) strokePath(context, chosen[key], width, height, 3 * scale, colors.selected, .96, [8 * scale, 6 * scale]);
  if (event) drawEvent(context, event[key], width, height, scale);
}

function renderOverlays() {
  if (!activeScene || !activeDraw || inspectView.hidden) return;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  for (const { key, image, canvas } of views) {
    if (!image.complete || !image.naturalWidth) continue;
    const width = Math.round(image.clientWidth * scale);
    const height = Math.round(image.clientHeight * scale);
    if (width === 0 || height === 0) continue;
    canvas.width = width;
    canvas.height = height;
    paintPaths(canvas.getContext("2d"), key, width, height, scale);
  }
}

for (const tab of dialogTabs) tab.addEventListener("click", () => setSceneView(tab.dataset.view));
for (const { image } of views) image.addEventListener("load", renderOverlays);
if ("ResizeObserver" in window) {
  const observer = new ResizeObserver(renderOverlays);
  for (const { image } of views) observer.observe(image);
}
violationSelect.addEventListener("change", showInspection);

byId("replay-scene").addEventListener("click", () => {
  sceneVideo.currentTime = 0;
  playMedia(sceneVideo);
});

dialog.addEventListener("close", () => {
  sceneVideo.pause();
  sceneVideo.removeAttribute("src");
  sceneVideo.load();
  document.body.classList.remove("scene-open");
  activeScene = undefined;
  activeDraw = undefined;
  previousCard?.focus({ preventScroll: true });
});

byId("scene-status").textContent = "Loading driving scenes…";
fetch("assets/scenes.json")
  .then((response) => {
    if (!response.ok) throw new Error(`Scene data returned ${response.status}`);
    return response.json();
  })
  .then((data) => {
    sceneData = data;
    const featured = data.scenes.filter((scene) => scene.featured);
    const initial = featured.length ? featured : data.scenes;
    renderGallery(initial);
    byId("scene-status").textContent = "";
    if (initial.length === data.scenes.length) return;

    showScenes.hidden = false;
    showScenes.textContent = `Show all ${data.scenes.length} scenes`;
    showScenes.addEventListener("click", () => {
      const showAll = showScenes.getAttribute("aria-expanded") === "false";
      showScenes.setAttribute("aria-expanded", String(showAll));
      showScenes.textContent = showAll ? "Show featured scenes" : `Show all ${data.scenes.length} scenes`;
      renderGallery(showAll ? data.scenes : initial);
    });
  })
  .catch((error) => {
    byId("scene-status").textContent = "Could not load the driving scenes. Reload the page to retry.";
    console.error(error);
  })
  .finally(() => gallery.setAttribute("aria-busy", "false"));

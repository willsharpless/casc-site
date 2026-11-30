(() => {
  "use strict";

  const researchMount = document.querySelector("#results-explorer");
  const selectionMount = document.querySelector("#selection-explorer");
  if (!researchMount && !selectionMount) return;

  const source = new URL("assets/results.json", document.currentScript.src);
  const percent = (value) => `${(100 * value).toFixed(1)}%`;
  const count = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });
  const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);

  const topics = {
    forecast: "Forecasting",
    shared: "Shared training",
    models: "Across models",
  };
  const questions = {
    "Risk > 16.6%": ["Failure relevance", "Is the chance of any violation greater than 16.6%?"],
    "Risk > 30%": ["Failure likely", "Is the chance of any violation greater than 30%?"],
    "Mean < 0.25": ["Mean close call", "Is the average joint safety margin below 0.25?"],
    "Mean < 0": ["Mean failure", "Is the average joint safety margin below zero?"],
  };
  const predicateLabels = {
    joint_minimum: "joint",
    corridor_clear: "stopping",
    on_road: "off-road",
    collision: "collision",
    lateral_clearance: "lateral",
    rear_end_collision: "rear-end",
    on_road_high_vel: "fast off-road",
    collision_with_vulnerable_user: "pedestrian",
    collision_airbag: "airbag",
  };
  const predicateColors = {
    joint_minimum: "#151e2d",
    corridor_clear: "#ff7f0e",
    on_road: "#2ca02c",
    collision: "#1f77b4",
    lateral_clearance: "#17becf",
    rear_end_collision: "#9467bd",
    on_road_high_vel: "#e377c2",
    collision_with_vulnerable_user: "#d62728",
    collision_airbag: "#8c564b",
  };
  const forecastGroups = [
    { source: "probes", methods: ["A2 CASC"] },
    { source: "probes", label: "Frontier models", methods: ["Astra", "Opus 5"] },
    { source: "probes", label: "K/V probes", methods: ["Last-token MLP", "Token-mean MLP"] },
    { source: "tuned", label: "VLM SFT", methods: ["A2 full SFT", "A2 numeric LoRA", "QwenVL full SFT", "QwenVL numeric LoRA"] },
    { source: "probes", methods: ["Random"] },
  ];
  const methodDescriptions = {
    "A2 CASC": "Cross-attention to the Alpamayo 2 K/V cache.",
    "Astra": "Zero-shot frontier VLM given the driving images and training-set priors.",
    "Opus 5": "Zero-shot frontier VLM given the driving images and training-set priors.",
    "Last-token MLP": "A shallow probe trained on the last token of the VLM cache.",
    "Token-mean MLP": "A shallow probe trained on a token-averaged VLM cache representation.",
    "Random": "Random predictions drawn from the training-set label frequency.",
    "A2 full SFT": "Alpamayo 2’s VLM fine-tuned to answer the safety questions.",
    "A2 numeric LoRA": "Alpamayo 2’s VLM adapted with LoRA to predict numeric safety statistics.",
    "QwenVL full SFT": "QwenVL fine-tuned to answer the safety questions.",
    "QwenVL numeric LoRA": "QwenVL adapted with LoRA to predict numeric safety statistics.",
  };
  const fineTuningLabels = {
    "A2 full SFT": "A2 SFT",
    "A2 numeric LoRA": "A2 LoRA",
    "QwenVL full SFT": "QwenVL SFT",
    "QwenVL numeric LoRA": "QwenVL LoRA",
  };
  const metricLabels = { f1: "F1", recall: "Recall" };
  const modelNames = { a2: "Alpamayo 2", a2e: "Alpamayo 2 Edge", qwen: "QwenDrive" };
  const modelMethods = { "A2 CASC": "a2", "A2E CASC": "a2e", "QwenDrive CASC": "qwen" };
  const state = {
    topic: "forecast",
    question: "overall",
    forecastMetric: "f1",
    modelMode: "specificity",
    cohort: "all held out",
    coverageMetric: "f1",
    selectionPredicate: "joint_minimum",
    candidates: 2,
  };

  function predicatePill(predicate) {
    return `<span class="predicate-pill" data-predicate="${escape(predicate)}">${escape(predicateLabels[predicate])}</span>`;
  }

  function select(field, title, options) {
    return `<label class="rx-field">
      <span>${escape(title)}</span>
      <select data-field="${field}" data-focus="${field}">
        ${Object.entries(options).map(([key, value]) => `
          <option value="${escape(key)}"${state[field] === key ? " selected" : ""}>${escape(value)}</option>
        `).join("")}
      </select>
    </label>`;
  }

  function switches(field, title, options) {
    return `<div class="rx-field">
      <span>${escape(title)}</span>
      <div class="rx-switches" role="group" aria-label="${escape(title)}">
        ${Object.entries(options).map(([key, value], index) => `
          <button type="button" aria-pressed="${state[field] === key}" data-field="${field}"
            data-value="${escape(key)}" data-focus="${field}-${index}">${escape(value)}</button>
        `).join("")}
      </div>
    </div>`;
  }

  function axes(stops, format) {
    return stops.map((value, index) => `
      <span style="--tick:${100 * index / (stops.length - 1)}%">${format(value)}</span>
    `).join("");
  }

  function bar(row) {
    return `<span class="rx-bar rx-${row.appearance || "solid"}"
      style="--series:${row.color};--value:${100 * row.score}%"></span>`;
  }

  function barAxis() {
    return `<div class="rx-bar-axis" aria-hidden="true">
      <div class="rx-wide-axis">${axes([0, 20, 40, 60, 80, 100], (v) => `${v}%`)}</div>
      <div class="rx-narrow-axis">${axes([0, 50, 100], (v) => `${v}%`)}</div>
    </div>`;
  }

  function makeForecastBars(groups) {
    return `<div class="rx-bars rx-forecast-bars">
      ${barAxis()}
      ${groups.map(({ label, rows }) => `
        <div class="rx-methods" ${label ? `role="group" aria-label="${escape(label)}"` : ""}>
          ${label ? `<span class="rx-bracket" aria-hidden="true">${escape(label)}</span>` : "<span></span>"}
          <div>${rows.map((row) => `
            <button class="rx-bar-row" type="button" data-datum="${escape(row.id)}" aria-pressed="false"
              aria-label="${escape(row.label)}, ${percent(row.score)}">
              <span class="rx-bar-label">${escape(row.label)}</span>
              <span class="rx-bar-track" aria-hidden="true">${bar(row)}</span>
              <span class="rx-bar-value" aria-hidden="true">${percent(row.score)}</span>
            </button>
          `).join("")}</div>
        </div>
      `).join("")}
    </div>`;
  }

  function makeGroupedBars(groups, legend) {
    return `<div class="rx-group-plot" style="--group-count:${groups.length}">
      <div class="rx-legend" aria-label="Chart legend">
        ${legend.map(({ label, appearance = "solid", color = "#637286" }) => `
          <span><i class="rx-bar rx-${appearance}" style="--series:${color}" aria-hidden="true"></i>${escape(label)}</span>
        `).join("")}
      </div>
      <div class="rx-group-frame">
        <div class="rx-group-grid" aria-hidden="true">
          ${axes([100, 80, 60, 40, 20, 0], (v) => `<span>${v}%</span>`)}
        </div>
        <div class="rx-group-axis" aria-hidden="true">
          ${axes([0, 50, 100], (v) => `${v}%`)}
        </div>
        <div class="rx-group-columns">
          ${groups.map(({ label, predicate, rows }) => `
            <div class="rx-category">
              <div class="rx-category-bars">
                ${rows.map((row) => `
                  <button type="button" data-datum="${escape(row.id)}" aria-pressed="false"
                    aria-label="${escape(row.label)}, ${percent(row.score)}">${bar(row)}</button>
                `).join("")}
              </div>
              <span class="rx-category-label">${predicate ? predicatePill(predicate) : escape(label)}</span>
            </div>
          `).join("")}
        </div>
      </div>
    </div>`;
  }

  function forecasts(data) {
    const overall = state.question === "overall";
    const groups = forecastGroups.map(({ source, label, methods }) => {
      const scores = data[source][state.forecastMetric];
      const rows = methods.map((method) => ({
        id: method,
        label: fineTuningLabels[method] || method,
        score: overall
          ? Object.keys(questions).reduce((total, question) => total + scores[question][method], 0) / Object.keys(questions).length
          : scores[state.question][method],
        color: data.colors[method],
        appearance: method.includes("LoRA") || method === "Token-mean MLP" ? "hatched"
          : method === "A2 CASC" ? "solid" : "muted",
        description: methodDescriptions[method],
      }));
      return { label, rows };
    });
    const [chartTitle, chartSubtitle] = overall
      ? ["Overall six-second forecast", "Unweighted average across the four joint-safety questions."]
      : questions[state.question];
    return {
      heading: "Can the cache forecast failures?",
      summary: "CASC has the highest reported F1 on all four six-second joint-safety questions.",
      controls: select("question", "Safety question", {
        overall: "Overall (four-question average)",
        ...Object.fromEntries(Object.entries(questions).map(([key, [label]]) => [key, `${label} · ${key}`])),
      }) + switches("forecastMetric", "Metric", metricLabels),
      chartTitle,
      chartSubtitle,
      axisLabel: metricLabels[state.forecastMetric],
      rows: groups.flatMap(({ rows }) => rows),
      defaultDatum: "A2 CASC",
      plot: makeForecastBars(groups),
      note: "Scores follow the paper. Frontier VLMs use a 751-scene cohort, while CASC, K/V probes, and VLM SFT use 13,074 held-out scenes.",
    };
  }

  function sharedTraining(data) {
    const legend = [
      { label: "Shared training", appearance: "solid" },
      { label: "Independent training", appearance: "hatched" },
    ];
    const groups = Object.entries(data.groups).map(([predicate, group]) => {
      const label = predicateLabels[predicate];
      const rows = legend.map(({ label: method, appearance }) => ({
        id: `${predicate}-${method}`,
        label: `${label} · ${method}`,
        predicate,
        detailSuffix: method,
        score: group.f1[method],
        color: predicateColors[predicate],
        appearance,
        description: `At least one of six A2 draws violates this check in ${percent(group.frequency)} of usable ClipGT scenes.`,
      }));
      return { label, predicate, rows };
    });
    return {
      heading: "Does learning hazards together help?",
      summary: "Shared supervision improves joint, collision, lateral and rear-end prediction. The independent critic does better on rare pedestrian failures.",
      controls: "",
      chartTitle: "Shared vs. independent training",
      chartSubtitle: "Predicting violation risk above 30% within six seconds.",
      axisLabel: "F1",
      rows: groups.flatMap(({ rows }) => rows),
      defaultDatum: groups[0].rows[0].id,
      plot: makeGroupedBars(groups, legend),
      note: "The experiment compared one A2 critic trained on all targets with independent critics for these five evaluated targets.",
    };
  }

  function acrossModels(data) {
    const modeControl = switches("modelMode", "Comparison", {
      specificity: "Policy specificity",
      coverage: "Predicate coverage",
    });
    if (state.modelMode === "specificity") {
      const modes = [
        { key: "self", label: "Own critic → own expert", appearance: "solid", description: "This model’s critic predicts failures of its own action expert." },
        { key: "cross_out", label: "Own critic → other experts", appearance: "hatched", description: "This model’s critic predicts the other action experts. Scores are averaged across the two experts." },
        { key: "cross_in", label: "Other critics → own expert", appearance: "hatched-reverse", description: "The other critics predict this model’s action expert. Scores are averaged across the two critics." },
      ];
      const groups = Object.entries(modelNames).map(([model, label]) => ({
        label,
        rows: modes.map(({ key, label: mode, appearance, description }) => ({
          id: `${model}-${key}`,
          label: `${label} · ${mode}`,
          score: data.specificity[state.cohort][model][key],
          color: data.colors[model],
          appearance,
          description,
        })),
      }));
      return {
        heading: "Does prediction depend on the action expert?",
        summary: "Alpamayo 2 and Alpamayo 2 Edge have stronger predictions for their own action experts. QwenDrive shows little self-prediction advantage.",
        controls: modeControl + select("cohort", "Scenes", {
          "all held out": "All held-out scenes",
          "significant held out": "Scenes with diverging outcomes",
        }),
        chartTitle: "Policy specificity by VLA",
        chartSubtitle: "Average F1 across four joint-safety questions.",
        axisLabel: "Mean F1",
        rows: groups.flatMap(({ rows }) => rows),
        defaultDatum: groups[0].rows[0].id,
        plot: makeGroupedBars(groups, modes),
        note: "The four questions use risk cutoffs of 8% and 30%, and mean-margin cutoffs of 0.25 and zero.",
      };
    }

    const groups = data.order.map((predicate) => {
      const label = predicateLabels[predicate];
      const rows = Object.entries(modelMethods).map(([method, model]) => ({
        id: `${predicate}-${model}`,
        label: `${label} · ${method}`,
        predicate,
        detailSuffix: method,
        score: data.coverage[state.coverageMetric][predicate][method],
        color: data.colors[model],
        description: `At least one of six Alpamayo 2 draws violates this check in ${percent(data.frequency[predicate])} of usable ClipGT scenes.`,
      }));
      return { label, predicate, rows };
    });
    const legend = Object.entries(modelMethods).map(([label, model]) => ({ label, color: data.colors[model] }));
    return {
      heading: "Which hazards are easier to predict?",
      summary: "Prediction quality generally follows scene frequency. Pedestrian and airbag failures remain difficult across models.",
      controls: modeControl + switches("coverageMetric", "Metric", metricLabels),
      chartTitle: "Failure-risk prediction by predicate",
      chartSubtitle: "Predicting a violation risk of at least 16.6%.",
      axisLabel: metricLabels[state.coverageMetric],
      rows: groups.flatMap(({ rows }) => rows),
      defaultDatum: groups[0].rows[0].id,
      plot: makeGroupedBars(groups, legend),
      note: "Alpamayo 2 and Alpamayo 2 Edge use six-second outcomes. QwenDrive uses five-second outcomes. The models are evaluated on different cohorts.",
    };
  }

  function makeCurve(series, order, activeRows) {
    const joint = "joint_minimum";
    const activePredicate = state.selectionPredicate;
    const axisTop = 0.45;
    const x = (k) => 100 * (k - 1) / 5;
    const y = (score) => 100 * (1 - score / axisTop);
    const lines = [...order.filter((predicate) => predicate !== joint), joint];
    const path = (predicate) => series[predicate].map(([k, score]) => `${x(k)},${y(score)}`).join(" ");
    const yGrid = [0, 0.1, 0.2, 0.3, 0.4].map((v) => `
      <span style="--tick:${y(v)}%"><span>${(100 * v).toFixed(0)}%</span></span>
    `).join("");
    return `<div class="rx-curve">
      <div class="rx-curve-legend" role="group" aria-label="Inspect a safety check">
        ${order.map((predicate) => `
          <button type="button" data-field="selectionPredicate" data-value="${predicate}"
            data-focus="selection-${predicate}" aria-pressed="${predicate === activePredicate}"
            ${predicate === joint ? 'aria-label="Overall (joint)"' : ''}
            class="${predicate === joint ? "rx-joint" : ""}" style="--series:${predicateColors[predicate]}">
            <i aria-hidden="true"></i>${predicate === joint ? "Overall " : ""}${predicatePill(predicate)}
          </button>
        `).join("")}
      </div>
      <div class="rx-curve-area">
        <div class="rx-curve-plot">
          <div class="rx-y-grid" aria-hidden="true">${yGrid}</div>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <polygon points="0,100 ${path(joint)} 100,100" />
            ${lines.map((predicate) => `
              <polyline class="${predicate === joint ? "rx-joint" : ""} ${predicate === activePredicate ? "rx-active-series" : ""}"
                points="${path(predicate)}" style="--series:${predicateColors[predicate]}" vector-effect="non-scaling-stroke" />
            `).join("")}
          </svg>
          ${activeRows.map((row) => `
            <button type="button" data-datum="${row.id}" aria-pressed="false"
              aria-label="${escape(row.label)}, ${percent(row.score)} failure reduction"
              style="--x:${x(row.k)}%;--y:${y(row.score)}%;--series:${predicateColors[activePredicate]}"><span></span></button>
          `).join("")}
          <div class="rx-x-axis" aria-hidden="true">${axes([1, 2, 3, 4, 5, 6], String)}</div>
        </div>
        <p>Candidate trajectories</p>
      </div>
    </div>`;
  }

  function trajectorySelection(data, order) {
    const predicate = state.selectionPredicate;
    const label = predicate === "joint_minimum" ? "Overall (joint)" : predicateLabels[predicate];
    const rows = data.series[predicate].map(([k, score, fewer, denominator]) => ({
      id: String(k),
      k,
      label: `${label} · ${k} ${k === 1 ? "candidate" : "candidates"}`,
      predicate,
      detailSuffix: `${k} ${k === 1 ? "candidate" : "candidates"}`,
      score,
      description: k === 1 ? "With one draw, the sole candidate is always selected."
        : `${count.format(fewer / denominator)} expected fewer failures across ${count.format(data.scenes)} scenes.`,
    }));
    return {
      chartTitle: "Failure reduction by candidate count",
      chartSubtitle: "Relative to choosing uniformly from the same candidates. Choose a safety check to inspect its curve.",
      axisLabel: "Reduction",
      rows,
      defaultDatum: String(state.candidates),
      plot: makeCurve(data.series, order, rows),
      note: "CASC selects one trajectory per scene for all eight checks. Outcomes are measured in fixed, non-reactive replay over six seconds.",
    };
  }

  function chartContent(chart) {
    return `<div class="rx-chart" role="group" aria-label="${escape(chart.chartTitle)} chart">
      <div class="rx-chart-head">
        <h4>${escape(chart.chartTitle)}</h4><span>${escape(chart.axisLabel)}</span>
        <p>${escape(chart.chartSubtitle)}</p>
      </div>
      ${chart.plot}
      <div class="rx-detail" aria-live="polite"></div>
      <p class="rx-note">${escape(chart.note)}</p>
    </div>`;
  }

  function bindChart(mount, chart, render, focusKey, onSelect) {
    const buttons = Array.from(mount.querySelectorAll("[data-datum]"));
    const detail = mount.querySelector(".rx-detail");
    let selected = chart.defaultDatum;
    let shown;

    function show(id) {
      if (id === shown) return;
      const datum = chart.rows.find((row) => row.id === id);
      if (!datum) return;
      shown = id;
      const title = datum.predicate ? `${predicatePill(datum.predicate)} · ${escape(datum.detailSuffix)}` : escape(datum.label);
      detail.innerHTML = `<span>${title}</span><strong>${percent(datum.score)}</strong>
        <p>${escape(datum.description)}</p>`;
    }

    function press() {
      for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.datum === selected));
      show(selected);
    }

    for (const button of buttons) {
      const id = button.dataset.datum;
      button.addEventListener("pointerenter", () => show(id));
      button.addEventListener("pointerleave", () => show(document.activeElement === button ? id : selected));
      button.addEventListener("focus", () => show(id));
      button.addEventListener("blur", () => show(selected));
      button.addEventListener("click", () => {
        selected = id;
        onSelect?.(id);
        press();
      });
    }
    press();

    for (const control of mount.querySelectorAll("[data-field]")) {
      const event = control.tagName === "SELECT" ? "change" : "click";
      control.addEventListener(event, () => {
        const value = control.dataset.value ?? control.value;
        const field = control.dataset.field;
        if (state[field] === value) return;
        state[field] = value;
        render(control.dataset.focus);
      });
    }

    if (focusKey) {
      const focused = Array.from(mount.querySelectorAll("[data-focus]"))
        .find((element) => element.dataset.focus === focusKey);
      focused?.focus({ preventScroll: true });
    }
  }

  function open(data) {
    function renderResearch(focusKey) {
      const chart = {
        forecast: () => forecasts(data.forecast),
        shared: () => sharedTraining(data.shared),
        models: () => acrossModels(data.models),
      }[state.topic]();

      researchMount.innerHTML = `<div class="rx">
        <div class="rx-tabs" role="group" aria-label="Research results">
          ${Object.entries(topics).map(([key, label]) => `
            <button type="button" data-field="topic" data-value="${key}" data-focus="tab-${key}"
              aria-pressed="${state.topic === key}">${label}</button>
          `).join("")}
        </div>
        <div class="rx-layout">
          <div class="rx-reading">
            <h3>${escape(chart.heading)}</h3>
            <p>${escape(chart.summary)}</p>
            ${chart.controls ? `<div class="rx-controls">${chart.controls}</div>` : ""}
          </div>
          ${chartContent(chart)}
        </div>
      </div>`;
      bindChart(researchMount, chart, renderResearch, focusKey);
    }

    function renderSelection(focusKey) {
      const chart = trajectorySelection(data.selection, data.models.order);
      selectionMount.innerHTML = `<div class="rx">${chartContent(chart)}</div>`;
      bindChart(selectionMount, chart, renderSelection, focusKey, (id) => { state.candidates = Number(id); });
    }

    if (researchMount) renderResearch();
    if (selectionMount) renderSelection();
  }

  fetch(source)
    .then((response) => {
      if (!response.ok) throw new Error(`Results data returned HTTP ${response.status}`);
      return response.json();
    })
    .then(open)
    .catch((error) => {
      for (const mount of [researchMount, selectionMount]) {
        if (mount) mount.textContent = "The interactive figures could not load.";
      }
      console.error(error);
    });
})();

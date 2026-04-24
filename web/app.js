// BTD Newsletter Studio — UI controller.

const STATE = {
  data: null,
  lastPrompt: null,
  apiConfigured: false,
  generating: false,
};

const SUGGESTIONS = [
  "Why capable teams still miss deadlines",
  "The cost of being 'always on'",
  "What hedge-laying taught me about strategy",
  "How to spot a productivity trap before it eats your week",
  "The Stoic case for boring rituals",
  "Why 'Not now' is the most underused word in business",
  "Reviewing the year: what I would do differently",
  "Calendar architecture for high-stakes work",
  "How to run a pre-mortem without it turning into moaning",
  "The Circle of Dignity — rules not up for negotiation",
];

function $(sel) {
  return document.querySelector(sel);
}

function option(value, label) {
  const o = document.createElement("option");
  o.value = value;
  o.textContent = label;
  return o;
}

function toast(msg, variant) {
  const t = $("#toast");
  t.textContent = msg;
  t.classList.toggle("is-error", variant === "error");
  t.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    t.hidden = true;
  }, 2800);
}

function loadData() {
  if (!window.BTD_DATA) {
    throw new Error(
      "data.js did not load. Run `npm run build` to generate web/data.js."
    );
  }
  STATE.data = window.BTD_DATA;
}

function populateDropdowns() {
  const { guests, themes, formats } = STATE.data;

  const formatSelect = $("#format");
  formats.forEach((f) => formatSelect.appendChild(option(f.id, f.label)));

  const guest1 = $("#guest1");
  const guest2 = $("#guest2");
  guest1.appendChild(option("", "— none —"));
  guest2.appendChild(option("", "— none —"));
  guests.forEach((g) => {
    guest1.appendChild(option(g.id, g.name));
    guest2.appendChild(option(g.id, g.name));
  });

  const theme = $("#theme");
  theme.appendChild(option("", "— no specific concept —"));
  themes.forEach((t) => theme.appendChild(option(t, t)));
}

function readForm() {
  const { data } = STATE;
  const format = data.formats.find((f) => f.id === $("#format").value) ?? data.formats[0];
  const guestIds = [$("#guest1").value, $("#guest2").value].filter(Boolean);
  const guests = guestIds
    .map((id) => data.guests.find((g) => g.id === id))
    .filter(Boolean);
  return {
    topic: $("#topic").value.trim(),
    format,
    guests,
    theme: $("#theme").value,
    angle: $("#angle").value,
  };
}

function assemble() {
  const form = readForm();
  const { system, user, combined } = window.BTDPrompt.assemble({
    data: STATE.data,
    ...form,
  });

  STATE.lastPrompt = { system, user, combined };

  const promptBox = $("#prompt-details");
  const output = $("#prompt-output");
  const meta = $("#prompt-meta");

  output.textContent = combined;
  promptBox.hidden = false;

  const charCount = combined.length.toLocaleString();
  const tokenEst = Math.round(combined.length / 4).toLocaleString();
  meta.textContent = `~${tokenEst} tokens · ${charCount} chars · ${form.guests.length} guest${form.guests.length === 1 ? "" : "s"}`;

  return STATE.lastPrompt;
}

async function copyPrompt() {
  if (STATE.generating) return;
  const prompt = assemble();
  const btn = $("#copy-prompt");
  try {
    await navigator.clipboard.writeText(prompt.combined);
    toast("Copied to clipboard — paste into Claude");
    btn.classList.add("is-success");
    const label = btn.querySelector(".btn-text");
    if (label) {
      const original = label.textContent;
      label.textContent = "Copied ✓";
      setTimeout(() => {
        label.textContent = original;
        btn.classList.remove("is-success");
      }, 1600);
    }
  } catch {
    toast("Copy failed — open 'View assembled prompt' and copy manually", "error");
  }
}

// ---- Server-side generation (streaming SSE) ----

async function generateDraft() {
  if (STATE.generating) return;

  const prompt = assemble();
  if (!prompt) return;

  const btn = $("#generate-draft");
  const label = btn.querySelector(".btn-text");
  const originalLabel = label?.textContent ?? "Generate draft";
  const copyBtn = $("#copy-prompt");
  const draftInput = $("#draft-input");

  STATE.generating = true;
  btn.disabled = true;
  copyBtn.disabled = true;
  btn.classList.add("is-loading");
  if (label) label.textContent = "Generating…";

  draftInput.value = "";
  renderPreview();

  // Drop the user into the preview section so they can watch it stream in.
  document
    .querySelector("section[data-step='5']")
    ?.scrollIntoView({ behavior: "smooth", block: "start" });

  let charCount = 0;
  const t0 = performance.now();

  try {
    const res = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ system: prompt.system, user: prompt.user }),
    });

    if (!res.ok || !res.body) {
      const errBody = await res.json().catch(() => ({ error: `HTTP ${res.status}` }));
      throw new Error(errBody.error || `HTTP ${res.status}`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    streamLoop: for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const events = buffer.split("\n\n");
      buffer = events.pop() ?? "";

      for (const raw of events) {
        const trimmed = raw.trim();
        if (!trimmed || trimmed.startsWith(":")) continue;

        let eventType = "message";
        let data = "";
        for (const line of raw.split("\n")) {
          if (line.startsWith("event: ")) eventType = line.slice(7).trim();
          else if (line.startsWith("data: ")) data = line.slice(6);
        }

        if (eventType === "error") {
          let msg = "Generation failed";
          try { msg = JSON.parse(data).error ?? msg; } catch {}
          throw new Error(msg);
        }
        if (eventType === "done") {
          break streamLoop;
        }
        if (eventType === "delta" && data) {
          try {
            const { text } = JSON.parse(data);
            if (text) {
              draftInput.value += text;
              charCount += text.length;
              renderPreview();
            }
          } catch {
            /* malformed chunk — ignore */
          }
        }
      }
    }

    const seconds = Math.round((performance.now() - t0) / 1000);
    toast(`Draft ready — ${charCount.toLocaleString()} chars in ${seconds}s`);
  } catch (err) {
    const msg = err?.message ?? "Generate failed";
    toast(msg, "error");
    console.error("[generate]", err);
  } finally {
    STATE.generating = false;
    btn.disabled = false;
    copyBtn.disabled = false;
    btn.classList.remove("is-loading");
    if (label) label.textContent = originalLabel;
  }
}

async function detectApi() {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    if (!res.ok) return false;
    const data = await res.json().catch(() => ({}));
    return Boolean(data?.apiConfigured);
  } catch {
    return false;
  }
}

// ---- Markdown rendering for preview ----

function escapeHTML(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function renderInline(text) {
  let s = escapeHTML(text);
  // links
  s = s.replace(
    /\[([^\]]+)\]\(([^)]+)\)/g,
    (_, t, u) =>
      `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`
  );
  // bold (**...**)
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  // italic (*...*) — only single asterisks not next to another
  s = s.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");
  return s;
}

function renderMarkdown(src) {
  const lines = src.replace(/\r\n/g, "\n").split("\n");
  const out = [];
  let buf = [];

  function flushPara() {
    if (buf.length) {
      out.push(`<p>${buf.map(renderInline).join("<br/>")}</p>`);
      buf = [];
    }
  }

  for (const line of lines) {
    if (!line.trim()) {
      flushPara();
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      flushPara();
      const level = h[1].length;
      out.push(`<h${level}>${renderInline(h[2])}</h${level}>`);
      continue;
    }
    if (line.match(/^---+$/)) {
      flushPara();
      out.push("<hr/>");
      continue;
    }
    if (line.match(/^>\s*/)) {
      flushPara();
      out.push(`<blockquote>${renderInline(line.replace(/^>\s*/, ""))}</blockquote>`);
      continue;
    }
    buf.push(line);
  }
  flushPara();
  return out.join("\n");
}

function renderPreview() {
  const src = $("#draft-input").value;
  const preview = $("#draft-preview");
  if (!src.trim()) {
    preview.hidden = true;
    preview.innerHTML = "";
    return;
  }
  preview.innerHTML = renderMarkdown(src);
  preview.hidden = false;
}

async function copyMarkdown() {
  const src = $("#draft-input").value;
  if (!src.trim()) return toast("Nothing to copy");
  await navigator.clipboard.writeText(src);
  toast("Markdown copied");
}

async function copyHTML() {
  const src = $("#draft-input").value;
  if (!src.trim()) return toast("Nothing to copy");
  await navigator.clipboard.writeText(renderMarkdown(src));
  toast("HTML copied");
}

function suggestTopic() {
  const input = $("#topic");
  const current = input.value.trim();
  let pick = current;
  let guard = 0;
  while (pick === current && guard++ < 6) {
    pick = SUGGESTIONS[Math.floor(Math.random() * SUGGESTIONS.length)];
  }
  input.value = pick;
}

function wireEvents() {
  $("#generate-draft").addEventListener("click", generateDraft);
  $("#copy-prompt").addEventListener("click", copyPrompt);
  $("#suggest-topic").addEventListener("click", suggestTopic);
  $("#draft-input").addEventListener("input", renderPreview);
  $("#copy-markdown").addEventListener("click", copyMarkdown);
  $("#copy-html").addEventListener("click", copyHTML);
  $("#clear-draft").addEventListener("click", () => {
    $("#draft-input").value = "";
    renderPreview();
  });
}

async function init() {
  try {
    loadData();
    populateDropdowns();
    wireEvents();
    STATE.apiConfigured = await detectApi();
    if (!STATE.apiConfigured) {
      // No server-side key — hide Generate, keep Copy prompt as the path.
      const gen = $("#generate-draft");
      if (gen) gen.hidden = true;
      const cardHead = document.querySelector(
        "section[data-step='4'] .card-head p"
      );
      if (cardHead) {
        cardHead.innerHTML =
          "Server-side generation is off (no API key). Use <strong>Copy prompt</strong> and paste into Claude.";
      }
    }
  } catch (err) {
    document.body.innerHTML = `<pre style="padding:32px;font-family:monospace;color:#ff9a9a;white-space:pre-wrap;">Failed to load:\n${err.message}</pre>`;
  }
}

init();

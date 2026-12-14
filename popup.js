const mailPackBtn = document.getElementById("mailPack");
const sortBtn = document.getElementById("sortNames");
const namesEl = document.getElementById("names");
const pauseEl = document.getElementById("pause");
const countEl = document.getElementById("count");
const startBtn = document.getElementById("start");
const stopBtn = document.getElementById("stop");
const statusEl = document.getElementById("status");
const logEl = document.getElementById("log");
const problemLabel = document.getElementById("problemLabel");
const problemsEl = document.getElementById("problems");
const keysEl = document.getElementById("keys");
const appEl = document.getElementById("app");
const drawerTab = document.getElementById("drawerTab");
const drawerEl = document.getElementById("drawer");
const pianoMark = document.getElementById("pianoMark");
let menuOpen = false;
const newListBtn = document.getElementById("newList");
const createBox = document.getElementById("createBox");
const createName = document.getElementById("createName");
const createMeta = document.getElementById("createMeta");
const createSave = document.getElementById("createSave");
const editingBar = document.getElementById("editing");
const editingName = document.getElementById("editingName");
const editingSave = document.getElementById("editingSave");
const editingClear = document.getElementById("editingClear");
const meetTitle = document.getElementById("meetTitle");
const meetPlace = document.getElementById("meetPlace");
const meetLink = document.getElementById("meetLink");
const meetTemplate = document.getElementById("meetTemplate");
const fillMeet = document.getElementById("fillMeet");
const copyMeet = document.getElementById("copyMeet");
const resetMeet = document.getElementById("resetMeet");
const pullTemplatesBtn = document.getElementById("pullTemplates");
const publishTemplatesBtn = document.getElementById("publishTemplates");
const githubTokenEl = document.getElementById("githubToken");
const sharePassEl = document.getElementById("sharePass");

const SHARED_REPO = "zemlyanskiserhio/extension-for-pasting-names";
const SHARED_PATH = "shared/templates.enc.json";
const SHARED_RAW = `https://raw.githubusercontent.com/${SHARED_REPO}/main/${SHARED_PATH}`;

const DEFAULT_TITLE = "Встреча о том о сем";
const DEFAULT_LINK = "https://alfabank.ktalk.ru/zemlyanskiy";
const DEFAULT_TEMPLATE = "ял яля";

let lists = [];
let packedNames = [];
let openId = null;
let editingId = null;
let renamingId = null;
let confirmDeleteId = null;
let creating = false;
let skipRenameBlur = false;
let confirmTimer = 0;
let meetTimer = 0;

function storageGet(keys) {
  if (!globalThis.chrome?.storage?.local) return Promise.resolve({});
  return chrome.storage.local.get(keys);
}

function storageSet(data) {
  if (!globalThis.chrome?.storage?.local) return Promise.resolve();
  return chrome.storage.local.set(data);
}

function parseNames(raw) {
  return String(raw || "")
    .split(/[;\n\r]+/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter((part) => part.length > 1);
}

const collator = new Intl.Collator(["ru", "en"], { sensitivity: "base", numeric: true });

function sortNames(names) {
  return [...names].sort((a, b) => collator.compare(a, b));
}

function sortedText(raw) {
  const text = String(raw || "");
  const names = parseNames(text);
  if (names.length < 2) return text;
  const separator = /[\n\r]/.test(text) ? "\n" : "; ";
  return sortNames(names).join(separator);
}

function byListName(a, b) {
  return collator.compare(a.name, b.name) || b.createdAt - a.createdAt;
}

let localStatusUntil = 0;

function setStatus(text) {
  statusEl.textContent = text;
}

function setLocalStatus(text) {
  localStatusUntil = Date.now() + 2800;
  setStatus(text);
}

function setPageStatus(text) {
  if (Date.now() < localStatusUntil) return;
  setStatus(text);
}

function renderLog(status) {
  const lines = [];
  if (status && !status.running && status.total) {
    for (const name of status.failed || []) lines.push({ text: `Failed: ${name}`, kind: "bad" });
    for (const name of status.skipped || []) lines.push({ text: `Skipped: ${name}`, kind: "" });
    if (!lines.length) lines.push({ text: "None failed or skipped.", kind: "ok" });
  } else {
    lines.push(...(status?.log || []));
  }
  logEl.replaceChildren();
  for (const line of lines) {
    const li = document.createElement("li");
    li.textContent = line.text;
    if (line.kind) li.className = line.kind;
    logEl.appendChild(li);
  }
  const names = status && !status.running && status.total
    ? [...(status.failed || []), ...(status.skipped || [])]
    : [];
  const text = names.join("; ");
  problemLabel.hidden = !text;
  problemsEl.hidden = !text;
  if (problemsEl.value !== text) {
    problemsEl.value = text;
    if (text) {
      problemsEl.focus();
      problemsEl.select();
    }
  }
}

function updateCount() {
  const n = parseNames(namesEl.value).length;
  countEl.textContent = n === 1 ? "1 person" : `${n} people`;
}

async function saveDraft() {
  const pause = Math.min(5000, Math.max(200, Number(pauseEl.value) || 600));
  await storageSet({ draft: namesEl.value, pause });
}

function uid() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `list-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function miniButton(text, title, onClick) {
  const button = el("button", "", text);
  button.type = "button";
  button.title = title;
  button.addEventListener("click", onClick);
  return button;
}

function sanitizeLists(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item) => item && typeof item.id === "string" && typeof item.text === "string")
    .map((item) => ({
      id: item.id,
      name: String(item.name || "List").replace(/\s+/g, " ").trim().slice(0, 40) || "List",
      text: String(item.text),
      meeting: snapshotMeeting(item.meeting),
      createdAt: Number(item.createdAt) || Date.now(),
      updatedAt: Number(item.updatedAt) || Date.now(),
    }))
    .sort(byListName);
}

function peopleLabel(count) {
  return count === 1 ? "1 person" : `${count} people`;
}

function savedLabel(list) {
  const when = new Date(list.updatedAt);
  if (Number.isNaN(when.getTime())) return "Saved";
  const sameDay = new Date().toDateString() === when.toDateString();
  if (sameDay) return `Updated ${when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
  return `Updated ${when.toLocaleDateString([], { day: "numeric", month: "short" })}`;
}

function persistLists() {
  return storageSet({ lists });
}

function snapshotMeeting(raw) {
  const source = raw && typeof raw === "object" ? raw : null;
  if (!source) return null;
  return {
    title: typeof source.title === "string" ? source.title : "",
    place: typeof source.place === "string" ? source.place : "",
    link: typeof source.link === "string" ? source.link : "",
    template: typeof source.template === "string" ? source.template : "",
  };
}

function currentMeeting() {
  return {
    title: meetTitle.value,
    place: meetPlace.value,
    link: meetLink.value,
    template: meetTemplate.value,
  };
}

function applyListMeeting(meeting) {
  const saved = snapshotMeeting(meeting);
  if (!saved) return;
  meetTitle.value = saved.title;
  meetPlace.value = saved.place;
  meetLink.value = saved.link;
  meetTemplate.value = saved.template;
  scheduleMeetingSave();
}

function withoutRepeatedLink(text, link) {
  if (!link) return text;
  let kept = false;
  return text.split("\n").filter((line) => {
    const bare = line.replace(/^[\s📅📍🔗.—-]+/u, "").trim();
    if (bare !== link) return true;
    if (kept) return false;
    kept = true;
    return true;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

function syncCreate() {
  createBox.hidden = !creating;
  newListBtn.textContent = creating ? "✕ Cancel" : "＋ Save list";
  const count = parseNames(namesEl.value).length;
  createMeta.textContent = count
    ? `Saves ${peopleLabel(count)} and the meeting note.`
    : "The field is empty.";
  createSave.disabled = count === 0;
}

function syncEditingBar() {
  const list = lists.find((item) => item.id === editingId);
  if (!list) {
    editingId = null;
    editingBar.hidden = true;
    namesEl.classList.remove("is-editing");
    return;
  }
  editingBar.hidden = false;
  editingName.textContent = `✏️ ${list.name}`;
  namesEl.classList.add("is-editing");
}

function buildKeyBody(list) {
  const body = el("div", "key-body");
  const count = parseNames(list.text).length;
  body.append(
    el("p", "key-meta", `${peopleLabel(count)} · ${savedLabel(list)}`),
    el("p", "key-hint", "Save stores the names and the meeting note."),
    el("p", "key-preview", list.text.trim())
  );
  const crud = el("div", "crud");
  const editingThis = editingId === list.id;
  const saveButton = miniButton("💾 Save", "Save the names and the meeting note into this list", () => saveInto(list.id));
  if (editingThis) saveButton.classList.add("accent");
  const deleteButton = miniButton(
    confirmDeleteId === list.id ? "✓ Yes" : "🗑️ Delete",
    confirmDeleteId === list.id ? "Click again to delete this list" : "Delete this list",
    () => {
      if (confirmDeleteId === list.id) deleteList(list.id);
      else armDelete(list.id);
    }
  );
  if (confirmDeleteId === list.id) deleteButton.classList.add("danger");
  crud.append(
    miniButton(
      editingThis ? "✏️ Editing" : "✏️ Edit",
      "Load these names and the meeting note",
      () => editList(list.id)
    ),
    miniButton("🏷 Rename", "Rename this list", () => {
      confirmDeleteId = null;
      renamingId = list.id;
      renderKeys();
    }),
    saveButton,
    deleteButton
  );
  body.appendChild(crud);
  return body;
}

function renderKeys() {
  const mark = lists.length ? `Lists · ${lists.length}` : "Lists";
  pianoMark.textContent = mark;
  drawerTab.textContent = mark;
  keysEl.replaceChildren();
  if (!lists.length) {
    keysEl.appendChild(el("p", "keys-empty", "Paste names, then save a list. It stays here after a reload."));
  }
  lists.forEach((list) => {
    const item = el("section", "key");
    if (openId === list.id) item.classList.add("open");
    if (editingId === list.id) item.classList.add("current");
    const top = el("div", "key-top");
    if (renamingId === list.id) {
      const input = el("input", "key-rename");
      input.type = "text";
      input.maxLength = 40;
      input.value = list.name;
      input.spellcheck = false;
      input.setAttribute("aria-label", "List name");
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          skipRenameBlur = true;
          renamingId = null;
          renderKeys();
        } else if (event.key === "Enter") {
          event.preventDefault();
          input.blur();
        }
      });
      input.addEventListener("blur", () => {
        if (skipRenameBlur) {
          skipRenameBlur = false;
          return;
        }
        commitRename(list.id, input.value);
      });
      top.appendChild(input);
      item.appendChild(top);
      keysEl.appendChild(item);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
      return;
    }
    const face = el("button", "key-face");
    face.type = "button";
    face.title = list.name;
    face.setAttribute("aria-expanded", openId === list.id ? "true" : "false");
    face.append(
      el("span", "key-emoji", "👥"),
      el("span", "key-name", list.name),
      el("span", "key-count", String(parseNames(list.text).length))
    );
    face.addEventListener("click", () => {
      confirmDeleteId = null;
      renamingId = null;
      const selecting = openId !== list.id;
      openId = selecting ? list.id : null;
      if (selecting) loadList(list.id);
      renderKeys();
      keysEl.querySelector(".key.open")?.scrollIntoView({ block: "nearest" });
    });
    top.appendChild(face);
    item.appendChild(top);
    if (openId === list.id) item.appendChild(buildKeyBody(list));
    keysEl.appendChild(item);
  });
  syncEditingBar();
}

function loadList(id) {
  const list = lists.find((item) => item.id === id);
  if (!list) return;
  editingId = id;
  namesEl.value = list.text;
  applyListMeeting(list.meeting);
  updateCount();
  saveDraft();
  setLocalStatus(
    list.meeting
      ? `Loaded «${list.name}» with its meeting note.`
      : `Loaded «${list.name}». Save it to keep a meeting note with this list.`
  );
}

function editList(id) {
  const list = lists.find((item) => item.id === id);
  if (!list) return;
  openId = id;
  loadList(id);
  renderKeys();
  namesEl.focus();
}

async function saveInto(id) {
  const list = lists.find((item) => item.id === id);
  if (!list) return;
  if (!parseNames(namesEl.value).length) {
    setLocalStatus("Paste at least one name before saving.");
    namesEl.focus();
    return;
  }
  namesEl.value = sortedText(namesEl.value);
  list.text = namesEl.value;
  list.meeting = currentMeeting();
  list.updatedAt = Date.now();
  editingId = id;
  try {
    await persistLists();
    setLocalStatus(`Saved «${list.name}».`);
  } catch (error) {
    setLocalStatus(error.message);
  }
  renderKeys();
}

function commitRename(id, value) {
  const list = lists.find((item) => item.id === id);
  renamingId = null;
  if (!list) {
    renderKeys();
    return;
  }
  const name = value.replace(/\s+/g, " ").trim().slice(0, 40);
  if (!name) {
    setLocalStatus("Type a name for the list.");
    renderKeys();
    return;
  }
  list.name = name;
  list.updatedAt = Date.now();
  lists.sort(byListName);
  persistLists().catch((error) => setLocalStatus(error.message));
  setLocalStatus(`Renamed to «${name}».`);
  renderKeys();
}

function armDelete(id) {
  confirmDeleteId = id;
  clearTimeout(confirmTimer);
  confirmTimer = setTimeout(() => {
    if (confirmDeleteId !== id) return;
    confirmDeleteId = null;
    renderKeys();
  }, 4000);
  renderKeys();
}

async function deleteList(id) {
  const list = lists.find((item) => item.id === id);
  lists = lists.filter((item) => item.id !== id);
  if (editingId === id) editingId = null;
  if (openId === id) openId = null;
  confirmDeleteId = null;
  clearTimeout(confirmTimer);
  try {
    await persistLists();
    setLocalStatus(list ? `Deleted «${list.name}».` : "Deleted.");
  } catch (error) {
    setLocalStatus(error.message);
  }
  renderKeys();
}

async function createList() {
  if (!parseNames(namesEl.value).length) {
    setLocalStatus("Paste at least one name, then save a list.");
    namesEl.focus();
    return;
  }
  const name = createName.value.replace(/\s+/g, " ").trim().slice(0, 40) || `List ${lists.length + 1}`;
  const list = {
    id: uid(),
    name,
    text: namesEl.value,
    meeting: currentMeeting(),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  list.text = sortedText(list.text);
  namesEl.value = list.text;
  lists.push(list);
  lists.sort(byListName);
  creating = false;
  openId = list.id;
  editingId = list.id;
  createName.value = "";
  syncCreate();
  try {
    await persistLists();
    setLocalStatus(`Saved «${name}».`);
  } catch (error) {
    setLocalStatus(error.message);
  }
  renderKeys();
}

function ensureMeetingDefaults() {
  if (!meetTitle.value.trim()) meetTitle.value = DEFAULT_TITLE;
  if (!meetLink.value.trim()) meetLink.value = DEFAULT_LINK;
  if (!meetPlace.value.trim()) meetPlace.value = DEFAULT_LINK;
  if (!meetTemplate.value.trim()) meetTemplate.value = DEFAULT_TEMPLATE;
}

function meetingParts() {
  ensureMeetingDefaults();
  const link = meetLink.value.trim() || DEFAULT_LINK;
  const place = (meetPlace.value.trim() || link).slice(0, 255);
  const source = meetTemplate.value.trim() ? meetTemplate.value : DEFAULT_TEMPLATE;
  let body = source.replaceAll("{place}", place).replaceAll("{link}", link);
  if (link && !body.includes(link)) body = `${body.trim()}\n\n${link}`;
  body = withoutRepeatedLink(body, link);
  return {
    title: (meetTitle.value.trim() || DEFAULT_TITLE).slice(0, 255),
    place,
    body,
  };
}

function scheduleMeetingSave() {
  clearTimeout(meetTimer);
  meetTimer = setTimeout(() => {
    storageSet({
      meeting: {
        title: meetTitle.value,
        place: meetPlace.value,
        link: meetLink.value,
        template: meetTemplate.value,
      },
    }).catch((error) => setLocalStatus(error.message));
  }, 200);
}

function applyMeeting(saved) {
  const meeting = saved && typeof saved === "object" ? saved : null;
  if (!meeting) return;
  if (typeof meeting.title === "string" && meeting.title.trim()) meetTitle.value = meeting.title;
  if (typeof meeting.place === "string" && meeting.place.trim()) meetPlace.value = meeting.place;
  if (typeof meeting.link === "string" && meeting.link.trim()) meetLink.value = meeting.link;
  if (typeof meeting.template === "string" && meeting.template.trim()) meetTemplate.value = meeting.template;
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id || !/^https?:/i.test(tab.url || "")) {
    throw new Error("Open the Outlook meeting page first.");
  }
  return tab;
}

async function inject(tabId) {
  const target = { tabId, allFrames: true };
  try {
    await chrome.scripting.executeScript({ target, files: ["content.js"] });
  } catch {
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  }
}

async function callPage(tabId, func, args) {
  const run = (target) => chrome.scripting.executeScript({ target, func, args });
  try {
    return await run({ tabId, allFrames: true });
  } catch {
    return await run({ tabId });
  }
}

function syncMailPack() {
  mailPackBtn.textContent = packedNames.length ? `📬 Recipients · ${packedNames.length}` : "📬 Recipients";
}

function setBusy(busy) {
  startBtn.disabled = busy;
  fillMeet.disabled = busy;
  mailPackBtn.disabled = busy;
}

function bestStatus(results) {
  const list = (results || []).map((entry) => entry.result).filter(Boolean);
  return (
    list.find((status) => status.running) ||
    list.find((status) => status.total) ||
    list.find((status) => status.hasField) ||
    list[0] ||
    null
  );
}

function describe(status) {
  if (!status) return "Could not reach the page. Refresh Outlook and try again.";
  if (!status.hasField && !status.running && !status.total) {
    return "Open a meeting («Добавьте людей») or a new email («Кому»).";
  }
  if (status.running) {
    return `Adding ${status.current} of ${status.total}: ${status.name}`;
  }
  if (status.total) {
    const head = status.message || "Done";
    return `${head}. Added ${status.added.length}, skipped ${status.skipped.length}, failed ${status.failed.length}.`;
  }
  return status.hasField
    ? "Field found. Paste names and start."
    : "Open a meeting («Добавьте людей») or a new email («Кому»).";
}

let pollTimer = 0;
let hookedTabId = 0;

async function refreshStatus() {
  try {
    const tab = await activeTab();
    if (hookedTabId !== tab.id) {
      await inject(tab.id);
      hookedTabId = tab.id;
    }
    let results = await callPage(tab.id, () => window.__owaBulkAddStatus?.() || null);
    let status = bestStatus(results);
    if (!status) {
      await inject(tab.id);
      hookedTabId = tab.id;
      results = await callPage(tab.id, () => window.__owaBulkAddStatus?.() || null);
      status = bestStatus(results);
    }
    setPageStatus(describe(status));
    renderLog(status);
    const running = !!status?.running;
    setBusy(running);
    stopBtn.disabled = !running;
  } catch (error) {
    setPageStatus(error.message);
    setBusy(false);
    stopBtn.disabled = true;
  }
}

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(refreshStatus, 400);
}

async function startAdding() {
  namesEl.value = sortedText(namesEl.value);
  const names = parseNames(namesEl.value);
  updateCount();
  if (!names.length) {
    setStatus("Paste at least one name.");
    setBusy(false);
    return false;
  }
  const pauseMs = Math.min(5000, Math.max(200, Number(pauseEl.value) || 600));
  pauseEl.value = String(pauseMs);
  setBusy(true);
  setStatus("Starting…");
  let tabId = 0;
  try {
    const tab = await activeTab();
    tabId = tab.id;
    await attachDebugger(tab.id);
    await saveDraft();
    await inject(tab.id);
    const results = await callPage(
      tab.id,
      (list, options) => window.__owaBulkAddStart?.(list, options) || { ok: false, reason: "not-loaded" },
      [names, { pauseMs }]
    );
    const hit = (results || []).map((entry) => entry.result).find((result) => result?.ok);
    if (!hit) {
      const reason = (results || []).map((entry) => entry.result?.reason).find(Boolean);
      setStatus(
        reason === "busy"
          ? "Already adding people on this page."
          : "Open a meeting («Добавьте людей») or a new email («Кому»)."
      );
      await detachDebugger(tabId);
      setBusy(false);
      return false;
    }
    stopBtn.disabled = false;
    startPolling();
    await refreshStatus();
    return true;
  } catch (error) {
    if (tabId) await detachDebugger(tabId);
    setStatus(error.message);
    setBusy(false);
    return false;
  }
}

startBtn.addEventListener("click", () => startAdding());

sortBtn.addEventListener("click", () => {
  const before = namesEl.value;
  namesEl.value = sortedText(before);
  updateCount();
  saveDraft();
  if (creating) syncCreate();
  setLocalStatus(namesEl.value === before ? "Already in A–Z order." : "Names sorted A–Z.");
});

async function attachDebugger(tabId) {
  try {
    await chrome.debugger.attach({ tabId }, "1.3");
  } catch (error) {
    const message = String(error?.message || error);
    if (/already attached/i.test(message)) return;
    throw new Error(`Could not type into Outlook: ${message}`);
  }
}

async function detachDebugger(tabId) {
  try {
    await chrome.debugger.detach({ tabId });
  } catch {
    /* The banner may already be gone. */
  }
}

stopBtn.addEventListener("click", async () => {
  stopBtn.disabled = true;
  try {
    const tab = await activeTab();
    await callPage(tab.id, () => window.__owaBulkAddStop?.());
  } catch (error) {
    setStatus(error.message);
  }
  await refreshStatus();
});

problemsEl.addEventListener("focus", () => problemsEl.select());
problemsEl.addEventListener("click", () => problemsEl.select());

namesEl.addEventListener("input", () => {
  updateCount();
  saveDraft();
  if (creating) syncCreate();
});

pauseEl.addEventListener("change", saveDraft);

newListBtn.addEventListener("click", () => {
  if (!creating && !parseNames(namesEl.value).length) {
    setLocalStatus("Paste at least one name, then save a list.");
    namesEl.focus();
    return;
  }
  creating = !creating;
  if (creating) {
    openId = null;
    renamingId = null;
    renderKeys();
  }
  syncCreate();
  if (creating) createName.focus();
});

createSave.addEventListener("click", createList);
createName.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    createList();
  } else if (event.key === "Escape") {
    creating = false;
    syncCreate();
  }
});

editingSave.addEventListener("click", () => {
  if (editingId) saveInto(editingId);
});

editingClear.addEventListener("click", () => {
  editingId = null;
  renderKeys();
});

for (const field of [meetTitle, meetPlace, meetLink, meetTemplate]) {
  field.addEventListener("input", scheduleMeetingSave);
}

fillMeet.addEventListener("click", async () => {
  setBusy(true);
  setStatus("Filling the meeting form…");
  let tabId = 0;
  try {
    const tab = await activeTab();
    tabId = tab.id;
    await attachDebugger(tab.id);
    await inject(tab.id);
    const results = await callPage(
      tab.id,
      (details) => window.__owaFillMeeting?.(details) || { ok: false, reason: "not-loaded" },
      [meetingParts()]
    );
    const hit = (results || []).map((entry) => entry.result).find((result) => result?.ok);
    const reason = (results || []).map((entry) => entry.result?.reason).find(Boolean);
    if (!hit && reason === "busy") {
      setStatus("Already adding people on this page.");
      stopBtn.disabled = false;
      startPolling();
      return;
    }
    if (!hit) {
      setStatus("The meeting fields were not found. Adding people if the form is open.");
    }
    await detachDebugger(tabId);
    tabId = 0;
    await startAdding();
  } catch (error) {
    if (tabId) await detachDebugger(tabId);
    setStatus(error.message);
    setBusy(false);
  }
});

function applyPackedNames() {
  packedNames = sortNames(packedNames);
  namesEl.value = packedNames.join("\n");
  updateCount();
  return saveDraft();
}

mailPackBtn.addEventListener("click", async () => {
  setBusy(true);
  setLocalStatus("Reading the people on this page…");
  let tabId = 0;
  try {
    const tab = await activeTab();
    tabId = tab.id;
    await inject(tab.id);
    const results = await callPage(tab.id, () => {
      const grab = window.__owaGrabRecipients;
      return grab ? grab() : { ok: false, reason: "not-loaded" };
    });
    const resultsList = (results || []).map((entry) => entry.result).filter(Boolean);
    const grabbed = resultsList.find((result) => result.ok && result.names?.length);
    if (grabbed) {
      packedNames = sortNames(grabbed.names);
      await storageSet({ recipientBuffer: packedNames });
      syncMailPack();
      await applyPackedNames();
      const where = grabbed.source === "meeting" ? "meeting" : "email";
      const aside = grabbed.skippedSelf ? " Your name was left out." : "";
      setLocalStatus((packedNames.length === 1
        ? `Copied 1 person from the ${where}.`
        : `Copied ${packedNames.length} people from the ${where}.`) + aside);
      setBusy(false);
      return;
    }
    setLocalStatus(resultsList.some((result) => result.reason === "only-self")
      ? "Only your name was on the page, so the list stayed empty."
      : "Open an email or a meeting first. People are listed in the header or under «Участники».");
    setBusy(false);
  } catch (error) {
    if (tabId) await detachDebugger(tabId);
    setLocalStatus(error instanceof Error ? error.message : "Could not read the email.");
    setBusy(false);
  }
});

copyMeet.addEventListener("click", async () => {
  const parts = meetingParts();
  const text = [parts.title, parts.place, parts.body].filter(Boolean).join("\n\n");
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.left = "-9999px";
    document.body.appendChild(area);
    area.select();
    try {
      copied = document.execCommand("copy");
    } finally {
      area.remove();
    }
  }
  if (!copied) {
    setLocalStatus("Could not copy. Select the preview and copy it.");
    return;
  }
  setLocalStatus("Meeting note copied.");
  copyMeet.textContent = "✓ Copied";
  setTimeout(() => {
    copyMeet.textContent = "📋 Copy note";
  }, 1500);
});

resetMeet.addEventListener("click", () => {
  meetTitle.value = DEFAULT_TITLE;
  meetPlace.value = DEFAULT_LINK;
  meetLink.value = DEFAULT_LINK;
  meetTemplate.value = DEFAULT_TEMPLATE;
  scheduleMeetingSave();
  setLocalStatus("Template reset to the stub.");
});

function sharePassphrase() {
  return sharePassEl.value;
}

function githubToken() {
  return githubTokenEl.value.trim().replace(/^(bearer|token)\s+/i, "");
}

async function githubFailure(response, fallback) {
  let detail = "";
  try {
    const body = await response.json();
    if (body && typeof body.message === "string") detail = body.message;
  } catch (error) {
    detail = "";
  }
  if (response.status === 401) {
    return new Error("GitHub refused that token. Use a personal access token that starts with ghp_ or github_pat_.");
  }
  if (response.status === 403) {
    return new Error(detail
      ? `This token cannot change the repository. ${detail}`
      : "This token cannot change the repository. Give it Contents read and write.");
  }
  return new Error(detail ? `${fallback} ${detail}` : fallback);
}

function rememberShareSecret() {
  return storageSet({ sharePass: sharePassEl.value, githubToken: githubTokenEl.value });
}

sharePassEl.addEventListener("change", () => {
  storageSet({ sharePass: sharePassEl.value });
});

function utf8ToBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  const size = 0x8000;
  for (let index = 0; index < bytes.length; index += size) {
    binary += String.fromCharCode(...bytes.subarray(index, index + size));
  }
  return btoa(binary);
}

pullTemplatesBtn.addEventListener("click", async () => {
  const passphrase = sharePassphrase();
  if (passphrase.length < 8) {
    setLocalStatus("Enter the passphrase they gave you. At least 8 characters.");
    sharePassEl.focus();
    return;
  }
  pullTemplatesBtn.disabled = true;
  setLocalStatus("Pulling shared templates…");
  try {
    await rememberShareSecret();
    const response = await fetch(`${SHARED_RAW}?t=${Date.now()}`);
    if (!response.ok) throw new Error("The shared templates file is not on GitHub yet.");
    let payload;
    try {
      payload = await Vault.decryptVault(await response.json(), passphrase);
    } catch (error) {
      if (error && (error.name === "OperationError" || error.name === "InvalidAccessError")) {
        throw new Error("That passphrase does not open the shared lists.");
      }
      throw error;
    }
    const incoming = sanitizeLists(payload.lists);
    const byId = new Map(lists.map((list) => [list.id, list]));
    for (const list of incoming) byId.set(list.id, list);
    lists = [...byId.values()].sort(byListName);
    await persistLists();
    if (payload.meeting) applyListMeeting(payload.meeting);
    setMenuOpen(true);
    renderKeys();
    setLocalStatus(incoming.length === 1
      ? "Pulled 1 shared list."
      : `Pulled ${incoming.length} shared lists.`);
  } catch (error) {
    setLocalStatus(error instanceof Error ? error.message : "Could not pull the templates.");
  } finally {
    pullTemplatesBtn.disabled = false;
  }
});

publishTemplatesBtn.addEventListener("click", async () => {
  const token = githubToken();
  const passphrase = sharePassphrase();
  if (passphrase.length < 8) {
    setLocalStatus("Choose a passphrase of at least 8 characters, then tell it only to them.");
    sharePassEl.focus();
    return;
  }
  if (!token) {
    setLocalStatus("Paste a GitHub token to publish. They only need the passphrase to pull.");
    return;
  }
  publishTemplatesBtn.disabled = true;
  setLocalStatus("Publishing the ciphered copy…");
  try {
    await rememberShareSecret();
    const packed = await Vault.encryptVault({ lists, meeting: currentMeeting() }, passphrase);
    const headers = {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
    };
    const current = await fetch(`https://api.github.com/repos/${SHARED_REPO}/contents/${SHARED_PATH}`, { headers });
    let sha;
    if (current.ok) sha = (await current.json()).sha;
    else if (current.status !== 404) throw await githubFailure(current, "GitHub did not accept the token.");
    const saved = await fetch(`https://api.github.com/repos/${SHARED_REPO}/contents/${SHARED_PATH}`, {
      method: "PUT",
      headers,
      body: JSON.stringify({
        message: "Update shared meeting templates",
        content: utf8ToBase64(`${JSON.stringify(packed, null, 2)}\n`),
        sha,
      }),
    });
    if (!saved.ok) throw await githubFailure(saved, "GitHub rejected the publish.");
    setLocalStatus("Published. Send them the passphrase, not the file.");
  } catch (error) {
    setLocalStatus(error instanceof Error ? error.message : "Could not publish the templates.");
  } finally {
    publishTemplatesBtn.disabled = false;
  }
});

function setMenuOpen(open) {
  menuOpen = open;
  appEl.classList.toggle("menu-open", open);
  drawerTab.setAttribute("aria-expanded", open ? "true" : "false");
  drawerEl.setAttribute("aria-hidden", open ? "false" : "true");
  drawerEl.inert = !open;
  drawerTab.title = open ? "Hide saved lists" : "Saved lists";
}

drawerTab.addEventListener("click", () => setMenuOpen(!menuOpen));

document.addEventListener("keydown", (event) => {
  const target = event.target;
  if (event.key !== "Escape" || (target instanceof Element && target.closest("input, textarea"))) return;
  if (creating || openId || renamingId) {
    creating = false;
    openId = null;
    renamingId = null;
    confirmDeleteId = null;
    syncCreate();
    renderKeys();
    return;
  }
  if (menuOpen) setMenuOpen(false);
});

ensureMeetingDefaults();
setMenuOpen(false);
syncCreate();
renderKeys();

storageGet(["draft", "pause", "lists", "meeting", "githubToken", "sharePass", "recipientBuffer"]).then((saved) => {
  if (typeof saved.draft === "string") namesEl.value = saved.draft;
  if (saved.pause) pauseEl.value = String(saved.pause);
  if (typeof saved.githubToken === "string") githubTokenEl.value = saved.githubToken;
  if (typeof saved.sharePass === "string") sharePassEl.value = saved.sharePass;
  packedNames = Array.isArray(saved.recipientBuffer)
    ? saved.recipientBuffer.map((name) => String(name).trim()).filter((name) => name.length > 1)
    : [];
  syncMailPack();
  lists = sanitizeLists(saved.lists);
  applyMeeting(saved.meeting);
  ensureMeetingDefaults();
  updateCount();
  renderKeys();
  if (globalThis.chrome?.tabs) refreshStatus().then(startPolling);
});

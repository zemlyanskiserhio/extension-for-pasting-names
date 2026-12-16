(() => {
  if (!window.__owaBulkAdd) {
    window.__owaBulkAdd = {
      abort: false,
      state: {
        running: false,
        current: 0,
        total: 0,
        name: "",
        added: [],
        skipped: [],
        failed: [],
        message: "",
        log: [],
      },
    };
  }

  const bus = window.__owaBulkAdd;

  function norm(value) {
    return String(value || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/[‐‑‒–—−]/g, "-")
      .replace(/[^a-zа-я0-9@.\-\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function tokensOf(name) {
    return norm(name).split(" ").filter((token) => token.length >= 2);
  }

  function nameVariants(name) {
    const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    const variants = [{ text: parts.join(" "), label: "" }];
    if (parts.length >= 2) {
      const [surname, given] = parts;
      if (parts.length >= 3) variants.push({ text: `${surname} ${given}`, label: "without the patronymic" });
      variants.push({ text: `${given} ${surname}`, label: "first name first, no patronymic" });
    }
    const seen = new Set();
    return variants.filter((variant) => {
      const key = norm(variant.text);
      if (!variant.text || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function nameHits(text, name) {
    const tokens = tokensOf(name);
    const haystack = norm(text);
    if (!tokens.length || !haystack.includes(tokens[0])) return 0;
    return tokens.filter((token) => haystack.includes(token)).length;
  }

  function isGoodMatch(text, name) {
    const tokens = tokensOf(name);
    const hits = nameHits(text, name);
    if (!tokens.length) return false;
    return tokens.length === 1 ? hits >= 1 : hits >= 2;
  }

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) === 0) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function findAddPeopleInput() {
    const selectors = [
      'input[aria-label="Добавьте людей"]',
      'input[aria-label="Add people"]',
      'input[aria-label="Add attendees"]',
      'input[aria-label="Add required attendees"]',
      'input[autoid="_fp_0"]',
    ];
    for (const selector of selectors) {
      const found = [...document.querySelectorAll(selector)].find(isVisible);
      if (found) return found;
    }
    return [...document.querySelectorAll("input[role='textbox'], input.textbox")].find((el) => {
      if (!isVisible(el)) return false;
      return /людей|people|attendee/i.test(el.getAttribute("aria-label") || "");
    }) || findComposeToInput();
  }

  function findComposeToInput() {
    return [...document.querySelectorAll('input[autoid="_fp_5"], input[role="textbox"]')].find((el) => {
      if (!isVisible(el)) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return false;
      if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) {
        return false;
      }
      return /^(кому|to)$/i.test((el.getAttribute("aria-label") || "").trim());
    }) || null;
  }

  function isMailField(input) {
    return /^(кому|to)$/i.test((input?.getAttribute("aria-label") || "").trim());
  }

  function composeWell(input) {
    return input?.closest('[autoid="_rw_0"]') || input?.closest('[autoid="_mcp_9"]') || null;
  }

  function chipUnresolved(el) {
    const shell = el.closest("._rw_l") || el.querySelector("._rw_l") || el;
    const title = `${shell.getAttribute("title") || ""} ${el.getAttribute("title") || ""}`;
    if (/неверно|incorrect|unresolved|не найден|couldn.?t find|not found/i.test(title)) return true;
    return shell.classList.contains("owa-color-neutral-red") || !!shell.querySelector(".owa-color-neutral-red");
  }

  function composeChips(input) {
    const well = composeWell(input);
    if (!well) return [];
    const chips = [...well.querySelectorAll("span._rw_v")].filter((el) => {
      if (!isVisible(el) || el.contains(input) || el.querySelector("input, textarea")) return false;
      return !el.closest('._fp_H, ._fp_7, [ispopup="1"]');
    });
    if (chips.length) return chips;
    return [...well.querySelectorAll('[autoid="_pe_d"], [autoid="_pe_b"], [autoid="_pe_o"], [autoid="_pe_i"]')].filter((el) => {
      if (!isVisible(el) || el.contains(input)) return false;
      return !el.closest('._fp_H, ._fp_7, [ispopup="1"]');
    });
  }

  function liveInput(fallback) {
    return findAddPeopleInput() || fallback;
  }

  function chipMatchesName(chip, name) {
    const a = tokensOf(chip.textContent);
    const b = tokensOf(name);
    if (!a.length || !b.length) return false;
    return a.every((token) => b.includes(token)) || b.every((token) => a.includes(token));
  }

  async function removeChip(input, chip) {
    const button = [...chip.querySelectorAll("button")].find((item) => {
      const label = `${item.getAttribute("aria-label") || ""} ${item.getAttribute("title") || ""}`;
      return /удал|remove/i.test(label);
    });
    if (!button) return false;
    const before = composeChips(liveInput(input)).length;
    await realClick(button);
    const deadline = Date.now() + 1200;
    while (Date.now() < deadline && composeChips(liveInput(input)).length >= before) await sleep(80);
    return composeChips(liveInput(input)).length < before;
  }

  async function removeUnresolvedSame(input, name) {
    for (let guard = 0; guard < 6; guard += 1) {
      const field = liveInput(input);
      const chip = composeChips(field).find((el) => chipUnresolved(el) && chipMatchesName(el, name));
      if (!chip) return;
      if (!(await removeChip(field, chip))) return;
    }
  }

  function unresolvedTexts(input) {
    return composeChips(input).filter(chipUnresolved).map((chip) => norm(chip.textContent));
  }

  async function dropNewUnresolved(input, baseline) {
    for (let guard = 0; guard < 8; guard += 1) {
      const field = liveInput(input);
      const keep = new Map();
      for (const text of baseline) keep.set(text, (keep.get(text) || 0) + 1);
      const fresh = composeChips(field).filter(chipUnresolved).find((chip) => {
        const text = norm(chip.textContent);
        const left = keep.get(text) || 0;
        if (left > 0) {
          keep.set(text, left - 1);
          return false;
        }
        return true;
      });
      if (!fresh) return;
      if (!(await removeChip(field, fresh))) return;
    }
  }

  async function settle() {
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline) {
      const field = findAddPeopleInput();
      if (field && !(field.value || "").trim() && !collectSuggestions(field).length) return;
      await sleep(100);
    }
  }

  function listedCount() {
    const input = findAddPeopleInput();
    if (input && isMailField(input)) return composeChips(input).length;
    return attendeeCount();
  }

  function attendeeRows() {
    return [...document.querySelectorAll('[autoid="_cm_g"]')];
  }

  function attendeeCount() {
    return attendeeRows().length;
  }

  function attendeeRemoveButton(row) {
    return [...row.querySelectorAll("button")].find((button) => {
      if (!isVisible(button)) return false;
      const title = (button.getAttribute("title") || "").trim();
      const labelledBy = button.getAttribute("aria-labelledby");
      const labelled = labelledBy ? (document.getElementById(labelledBy)?.textContent || "") : "";
      return /^(удалить|remove)$/i.test(title) || /удалить участника|remove attendee|remove participant/i.test(labelled);
    }) || null;
  }

  async function clearAttendees() {
    let removed = 0;
    for (let guard = 0; guard < 100; guard += 1) {
      const row = attendeeRows().find((item) => attendeeRemoveButton(item));
      if (!row) break;
      const button = attendeeRemoveButton(row);
      const before = attendeeCount();
      await realClick(button);
      const deadline = Date.now() + 1600;
      while (Date.now() < deadline && attendeeCount() >= before) await sleep(80);
      if (attendeeCount() >= before) break;
      removed += 1;
    }
    return removed;
  }

  function resolvedChip(input, name) {
    return composeChips(input).some((chip) => !chipUnresolved(chip) && isGoodMatch(chip.textContent, name));
  }

  function alreadyListed(name) {
    const input = findAddPeopleInput();
    if (input && isMailField(input)) {
      if (fieldHasName(input, name)) return false;
      return resolvedChip(input, name);
    }
    return attendeeRows().some((row) => isGoodMatch(row.textContent, name));
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function frameOffset() {
    let x = 0;
    let y = 0;
    let view = window;
    while (view !== view.top) {
      const frame = view.frameElement;
      if (!frame) break;
      const rect = frame.getBoundingClientRect();
      x += rect.left;
      y += rect.top;
      view = view.parent;
    }
    return { x, y };
  }

  async function keys(type, payload) {
    let response;
    try {
      response = await chrome.runtime.sendMessage({ type, ...payload });
    } catch (error) {
      throw new Error(error?.message || "Reload the extension, then start again.");
    }
    if (!response?.ok) {
      throw new Error(response?.error || "Outlook did not accept the keystroke. Reload the extension.");
    }
  }

  function pointOf(el) {
    const rect = el.getBoundingClientRect();
    const frame = frameOffset();
    return {
      x: Math.round(rect.left + Math.max(1, Math.min(rect.width / 2, 180)) + frame.x),
      y: Math.round(rect.top + Math.max(1, Math.min(rect.height / 2, 22)) + frame.y),
    };
  }

  function scrollParent(el) {
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const overflow = getComputedStyle(node).overflowY;
      if (/(auto|scroll)/.test(overflow) && node.scrollHeight > node.clientHeight + 4) return node;
    }
    return document.scrollingElement || document.documentElement;
  }

  // The balloon opens below the field. When the recipient list has grown and the
  // field sits near the bottom of the window, scroll up so there is room for it.
  function makeRoomBelow(input, need) {
    const wanted = need || 400;
    const rect = input.getBoundingClientRect();
    const over = rect.bottom + wanted - window.innerHeight;
    if (over <= 0) return false;
    const spare = Math.max(0, rect.top - 90);
    const delta = Math.min(over, spare);
    if (delta <= 1) return false;
    const parent = scrollParent(input);
    const before = parent.scrollTop;
    parent.scrollTop = before + delta;
    return parent.scrollTop !== before;
  }

  function findDirectorySearch(input) {
    const wording = /поиск в каталоге|search (the )?directory/i;
    const rect = input.getBoundingClientRect();
    const found = [...document.querySelectorAll("div, span, a, button, li")].filter((el) => {
      if (!isVisible(el) || !nearInput(el, input)) return false;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (!wording.test(text) || text.length > 120) return false;
      return ![...el.children].some((child) => wording.test(child.textContent || ""));
    });
    found.sort((a, b) => {
      const da = Math.abs(a.getBoundingClientRect().top - rect.bottom);
      const db = Math.abs(b.getBoundingClientRect().top - rect.bottom);
      return da - db;
    });
    return found[0] || null;
  }

  async function focusField(input) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await realClick(input);
      await sleep(50);
      if (document.activeElement === input) return true;
      input.focus();
      if (document.activeElement === input) return true;
    }
    return document.activeElement === input;
  }

  async function realClick(el) {
    const host = document.getElementById("owa-bulk-add-host");
    const previous = host ? host.style.visibility : "";
    if (host) host.style.visibility = "hidden";
    try {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      await sleep(40);
      const point = pointOf(el);
      await keys("owa-keys.click", point);
    } finally {
      if (host) host.style.visibility = previous;
    }
  }

  function caretToEnd(input) {
    input.focus();
    const length = (input.value || "").length;
    if (typeof input.setSelectionRange === "function") input.setSelectionRange(length, length);
  }

  function withoutLast(text) {
    const chars = Array.from(text);
    chars.pop();
    return chars.join("");
  }

  async function waitForField(input, ready, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    let value = input.value || "";
    while (Date.now() < deadline) {
      value = input.value || "";
      if (ready(value)) return value;
      await sleep(30);
    }
    return input.value || "";
  }

  async function replaceField(input, text) {
    for (let attempt = 0; attempt < 2 && (input.value || "") !== text; attempt += 1) {
      caretToEnd(input);
      await keys("owa-keys.chord", { name: "selectAll" });
      await sleep(30);
      if (text) await keys("owa-keys.paste", { text });
      else await keys("owa-keys.chord", { name: "backspace" });
      await waitForField(input, (value) => value === text, 300);
    }
  }

  async function clearTyped(start) {
    for (let pass = 0; pass < 3; pass += 1) {
      let guard = 0;
      while ((liveInput(start).value || "") && guard < 80) {
        if (bus.abort) return;
        const field = liveInput(start);
        if (document.activeElement !== field) await focusField(field);
        if (document.activeElement !== field) break;
        const before = field.value;
        caretToEnd(field);
        await keys("owa-keys.chord", { name: "backspace" });
        const after = await waitForField(field, (value) => value.length < before.length, 220);
        if (after.length >= before.length) break;
        guard += 1;
      }
      if (!(liveInput(start).value || "")) return;
      const field = liveInput(start);
      await focusField(field);
      if (document.activeElement !== field) return;
      caretToEnd(field);
      await keys("owa-keys.chord", { name: "selectAll" });
      await sleep(40);
      await keys("owa-keys.chord", { name: "backspace" });
      await sleep(120);
    }
  }

  async function prepareField(start) {
    let input = liveInput(start);
    await focusField(input);
    await sleep(60);
    if (collectSuggestions(input).length) {
      await keys("owa-keys.chord", { name: "escape" });
      await sleep(60);
      input = liveInput(input);
      await focusField(input);
      await sleep(60);
    }
    if (isMailField(input)) {
      await clearTyped(input);
      return;
    }
    for (let attempt = 0; attempt < 3 && liveInput(input).value; attempt += 1) {
      if (bus.abort) return;
      await replaceField(liveInput(input), "");
    }
    await clearTyped(input);
  }

  async function waitForBalloon(start, timeoutMs) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (bus.abort) return false;
      if (collectSuggestions(liveInput(start)).length) return true;
      await sleep(80);
    }
    return false;
  }

  // Always: type the first letter, wait for the balloon, pause. Then the rest:
  //   mode "paste": the whole rest in one go
  //   mode "tail":  the rest except its last two letters pasted, those two typed
  async function pasteName(start, text, mode) {
    const chars = Array.from(text);
    let input = liveInput(start);
    if (!(await focusField(input))) return false;
    if ((input.value || "").trim()) return false;
    if (makeRoomBelow(input)) await sleep(160);
    caretToEnd(input);

    await keys("owa-keys.char", { char: chars[0] });
    const typedFirst = await waitForField(input, (value) => value.length > 0, 500);
    if (!typedFirst) return false;
    let shown = await waitForBalloon(input, 1500);
    if (!shown) {
      input = liveInput(input);
      if (makeRoomBelow(input, 520)) {
        await sleep(200);
        shown = await waitForBalloon(input, 1200);
      }
    }
    await sleep(350);

    const rest = chars.slice(1);
    if (!rest.length) return true;
    const tailLength = mode === "tail" ? Math.min(2, rest.length) : 0;
    const head = rest.slice(0, rest.length - tailLength).join("");
    const typedTail = rest.slice(rest.length - tailLength);

    if (head) {
      const expected = chars[0] + head;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        input = liveInput(input);
        if (document.activeElement !== input && !(await focusField(input))) return false;
        caretToEnd(input);
        const before = input.value || "";
        await keys("owa-keys.paste", { text: head });
        const landed = await waitForField(input, (value) => value.trim() === expected, 700);
        if (landed.trim() === expected) break;
        if (landed !== before || attempt === 1) return false;
      }
    }
    for (const char of typedTail) {
      input = liveInput(input);
      if (document.activeElement !== input && !(await focusField(input))) return false;
      caretToEnd(input);
      await keys("owa-keys.char", { char });
      await sleep(90);
    }
    return true;
  }

  async function nudgeLastChar(start) {
    const input = liveInput(start);
    const last = Array.from(input.value || "").pop();
    if (!last || document.activeElement !== input) return;
    caretToEnd(input);
    await keys("owa-keys.chord", { name: "backspace" });
    await sleep(90);
    caretToEnd(input);
    await keys("owa-keys.char", { char: last });
  }

  function rowText(el) {
    return (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim();
  }

  function ownText(el) {
    return [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join("")
      .replace(/\s+/g, " ")
      .trim();
  }

  function nearInput(el, input) {
    if (!input || !el) return true;
    const box = el.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    const well = (composeWell(input) || input).getBoundingClientRect();
    if (box.width < 40 || box.height < 16) return false;
    const vertical = box.bottom >= field.top - 560 && box.top <= field.bottom + 560;
    const horizontal = box.right >= well.left - 80 && box.left <= well.right + 80;
    return vertical && horizontal;
  }

  function isCalendarNoise(text) {
    return /(понедельник|вторник|сред[аы]|четверг|пятниц|суббот|воскресень|monday|tuesday|wednesday|thursday|friday|saturday|sunday)/i.test(text);
  }

  function emailCount(text) {
    return (String(text).match(/[^\s@]+@[^\s@]+/g) || []).length;
  }

  function widenRow(el, stopAt) {
    let row = el;
    while (row.parentElement && row.parentElement !== stopAt) {
      const parentText = rowText(row.parentElement);
      if (emailCount(parentText) !== 1 || parentText.length > 240) break;
      row = row.parentElement;
    }
    return row;
  }

  function contactRows(popup) {
    const seeds = [...popup.querySelectorAll("div, li, button, a, span")].filter((el) => {
      if (!isVisible(el) || el.closest('[autoid="_cm_g"]')) return false;
      const text = rowText(el);
      if (!/@/.test(text) || text.length > 200 || isCalendarNoise(text)) return false;
      return ![...el.children].some((child) => /@/.test(child.innerText || ""));
    });
    const seen = new Set();
    const rows = [];
    for (const seed of seeds) {
      const row = widenRow(seed, popup);
      if (seen.has(row)) continue;
      seen.add(row);
      const text = rowText(row);
      if (!text || isCalendarNoise(text)) continue;
      rows.push({ el: row, text });
    }
    return rows;
  }

  function labelText(el) {
    const own = ownText(el);
    if (own) return own;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    return text.length <= 48 ? text : "";
  }

  function findPeoplePopup(input) {
    const header = /предлагаемые контакты|suggested contacts|^suggestions$|другие предложения/i;
    const labels = [...document.querySelectorAll("div, span, label, p, strong")].filter((el) => {
      return isVisible(el) && header.test(labelText(el)) && nearInput(el, input);
    });
    if (!labels.length) return null;
    let node = labels[0];
    let best = node.parentElement || node;
    for (let depth = 0; depth < 8 && node.parentElement; depth += 1) {
      node = node.parentElement;
      if (!isVisible(node)) break;
      const text = node.innerText || "";
      if (text.length > 2500) break;
      if (emailCount(text) >= 1 && nearInput(node, input)) best = node;
      if (emailCount(text) >= 2) break;
    }
    return best;
  }

  function findPositionedPeopleMenu(input) {
    const menus = [...document.querySelectorAll("div")].filter((el) => {
      if (!isVisible(el) || !nearInput(el, input)) return false;
      const style = getComputedStyle(el);
      const floating = style.position === "absolute" || style.position === "fixed" || el.getAttribute("ispopup") === "1";
      if (!floating) return false;
      const text = el.innerText || "";
      return /@/.test(text) && text.length < 2500 && !isCalendarNoise(text);
    });
    menus.sort((a, b) => {
      const ar = a.getBoundingClientRect();
      const br = b.getBoundingClientRect();
      return ar.width * ar.height - br.width * br.height;
    });
    return menus[0] || null;
  }

  function menuFromInput(input) {
    const id = input?.getAttribute("aria-controls") || input?.getAttribute("aria-owns") || "";
    const node = id ? document.getElementById(id) : null;
    return node && isVisible(node) ? node : null;
  }

  function fieldPopup(input) {
    const host = input?.closest(".findControlWrapper")?.querySelector("._fp_H");
    if (!host || !isVisible(host)) return null;
    const text = (host.innerText || "").replace(/\s+/g, " ").trim();
    return text.length > 2 ? host : null;
  }

  function popupRoot(input) {
    return fieldPopup(input) || menuFromInput(input) || findPeoplePopup(input) || findPositionedPeopleMenu(input);
  }

  function collectSuggestions(input) {
    const popup = popupRoot(input);
    if (!popup) return [];
    const rows = contactRows(popup);
    if (rows.length) return rows;
    return [...popup.querySelectorAll('[role="option"]')].filter(isVisible).map((el) => ({
      el,
      text: rowText(el),
    })).filter((row) => row.text && !isCalendarNoise(row.text));
  }

  function fieldHasName(input, name) {
    const value = norm(input.value);
    const surname = tokensOf(name)[0];
    return !!surname && value.includes(surname);
  }

  // Directory results do not always show an email, so look for the name itself.
  function looseSuggestions(input, name) {
    const popup = popupRoot(input);
    if (!popup) return [];
    const rows = [...popup.querySelectorAll("div, li, button, a, span")]
      .filter((el) => isVisible(el) && !el.closest('span._rw_v, [autoid="_cm_g"], #owa-bulk-add-host'))
      .map((el) => ({ el, text: rowText(el) }))
      .filter((row) => row.text && row.text.length <= 220 && !isCalendarNoise(row.text) && isGoodMatch(row.text, name));
    return rows.filter((row) => !rows.some((other) => other !== row && row.el.contains(other.el)));
  }

  function rankedSuggestions(input, name) {
    const rank = (rows) => rows
      .map((item, index) => ({ ...item, index, hits: nameHits(item.text, name) }))
      .filter((item) => isGoodMatch(item.text, name))
      .sort((a, b) => b.hits - a.hits || a.index - b.index);
    const strict = rank(collectSuggestions(input));
    return strict.length ? strict : rank(looseSuggestions(input, name));
  }

  // Resolves on the next change anywhere on the page, or after ms. Lets us react to a
  // balloon that only blinks for a moment instead of polling past it.
  function nextChange(ms) {
    return new Promise((resolve) => {
      let finished = false;
      const observer = new MutationObserver(() => finish());
      const timer = setTimeout(() => finish(), ms);
      function finish() {
        if (finished) return;
        finished = true;
        observer.disconnect();
        clearTimeout(timer);
        resolve();
      }
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        characterData: true,
      });
    });
  }

  function hasUnresolved(input, name) {
    return composeChips(input).some((chip) => chipUnresolved(chip) && chipMatchesName(chip, name));
  }

  async function waitForSuggestion(name, start, timeoutMs) {
    const startedAt = Date.now();
    let deadline = startedAt + timeoutMs;
    let emptySince = 0;
    let nudged = false;
    let directoryClicked = false;
    while (Date.now() < deadline) {
      if (bus.abort) return null;
      const input = liveInput(start);
      if (hasUnresolved(input, name)) return null;
      if (fieldHasName(input, name)) {
        emptySince = 0;
        const ranked = rankedSuggestions(input, name);
        if (ranked.length) return ranked[0];
        if (!directoryClicked) {
          const link = findDirectorySearch(input);
          if (link) {
            directoryClicked = true;
            log(`Clicking «Поиск в каталоге»: ${name}`);
            await realClick(link);
            deadline = Math.max(deadline, Date.now() + 4500);
            await nextChange(400);
            continue;
          }
        }
        if (!nudged && !directoryClicked && Date.now() - startedAt > 1500) {
          nudged = true;
          await nudgeLastChar(input);
        }
      } else if (!emptySince) {
        emptySince = Date.now();
      } else if (Date.now() - emptySince > 700) {
        return null;
      }
      await nextChange(100);
      await sleep(20);
    }
    return rankedSuggestions(liveInput(start), name)[0] || null;
  }

  async function waitUntilAdded(before, name, ms) {
    const deadline = Date.now() + ms;
    while (Date.now() < deadline) {
      if (bus.abort) return false;
      if (alreadyListed(name)) return true;
      await sleep(80);
    }
    return alreadyListed(name) || (!isMailField(findAddPeopleInput()) && listedCount() > before);
  }

  function highlightedIndex(rows, input) {
    const activeId = input?.getAttribute("aria-activedescendant") || "";
    const active = activeId ? document.getElementById(activeId) : null;
    return rows.findIndex((row) => {
      if (active && (row.el === active || row.el.contains(active))) return true;
      if (row.el.getAttribute("aria-selected") === "true") return true;
      return !!row.el.querySelector('[aria-selected="true"]');
    });
  }

  function bestSuggestionIndex(rows, name) {
    return rows
      .map((row, index) => ({ index, hits: nameHits(row.text, name) }))
      .filter((row) => isGoodMatch(rows[row.index].text, name))
      .sort((a, b) => b.hits - a.hits || a.index - b.index)[0]?.index ?? -1;
  }

  async function highlightSuggestion(input, name) {
    input.focus();
    await sleep(40);
    let stuck = -2;
    for (let step = 0; step < 6; step += 1) {
      const rows = collectSuggestions(input);
      const want = bestSuggestionIndex(rows, name);
      if (want < 0) return false;
      const have = highlightedIndex(rows, input);
      if (have === want) return true;
      if (have < 0) return false;
      if (step > 0 && have === stuck) return false;
      stuck = have;
      await keys("owa-keys.chord", { name: "down" });
      await sleep(70);
    }
    const rows = collectSuggestions(input);
    return highlightedIndex(rows, input) === bestSuggestionIndex(rows, name);
  }

  async function chooseSuggestion(item, input, before, name) {
    if (isMailField(input) && await highlightSuggestion(input, name)) {
      await keys("owa-keys.chord", { name: "enter" });
      if (await waitUntilAdded(before, name, 1800)) return true;
      if (hasUnresolved(liveInput(input), name)) {
        await removeUnresolvedSame(input, name);
        return false;
      }
    }
    // The balloon re-renders while results arrive, so look again and click again.
    let clicked = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      if (bus.abort) return false;
      const rows = rankedSuggestions(liveInput(input), name);
      if (!rows.length) {
        await nextChange(150);
        continue;
      }
      clicked = true;
      await realClick(rows[0].el);
      if (await waitUntilAdded(before, name, attempt === 0 ? 1600 : 1200)) return true;
    }
    if (!clicked && item?.el?.isConnected) {
      await realClick(item.el);
      if (await waitUntilAdded(before, name, 1200)) return true;
    }
    if (!isMailField(input)) {
      await realClick(liveInput(input));
      await keys("owa-keys.chord", { name: "enter" });
      if (await waitUntilAdded(before, name, 1200)) return true;
    }
    if (isMailField(input)) await removeUnresolvedSame(input, name);
    return false;
  }

  function log(text, kind) {
    bus.state.log.push({ text, kind: kind || "" });
    if (bus.state.log.length > 12) bus.state.log.splice(0, bus.state.log.length - 12);
    renderPanel();
  }

  function publicStatus() {
    const state = bus.state;
    return {
      running: state.running,
      hasField: !!findAddPeopleInput(),
      current: state.current,
      total: state.total,
      name: state.name,
      added: state.added.slice(),
      skipped: state.skipped.slice(),
      failed: state.failed.slice(),
      message: state.message,
      log: state.log.slice(-8),
    };
  }

  function renderPanel() {
    const host = document.getElementById("owa-bulk-add-host");
    if (!host?.shadowRoot) return;
    const root = host.shadowRoot;
    const state = bus.state;
    const title = root.getElementById("title");
    const detail = root.getElementById("detail");
    const lines = root.getElementById("lines");
    const stop = root.getElementById("stop");
    if (state.running) {
      title.textContent = `${state.current} / ${state.total}`;
      detail.textContent = state.name ? `${state.message}: ${state.name}` : state.message;
    } else if (state.total) {
      title.textContent = state.message || "Done";
      detail.textContent = `Added ${state.added.length}, skipped ${state.skipped.length}, failed ${state.failed.length}.`;
    }
    stop.hidden = false;
    stop.textContent = state.running ? "Stop" : "Close";
    const report = !state.running && state.total
      ? [
          ...state.failed.map((name) => ({ text: `Failed: ${name}`, kind: "bad" })),
          ...state.skipped.map((name) => ({ text: `Skipped: ${name}`, kind: "" })),
        ]
      : state.log.slice(-6);
    const shown = report.length || state.running
      ? report
      : [{ text: "None failed or skipped.", kind: "ok" }];
    lines.replaceChildren();
    for (const line of state.total && !state.running ? shown : report) {
      const row = document.createElement("div");
      row.textContent = line.text;
      if (line.kind === "bad") row.style.color = "#a4262c";
      if (line.kind === "ok") row.style.color = "#0b6a0b";
      lines.appendChild(row);
    }
    const copy = ensureCopyBox(root);
    const problematic = !state.running && state.total
      ? [...state.failed, ...state.skipped].join("; ")
      : "";
    copy.value = problematic;
    copy.hidden = !problematic;
    root.getElementById("copyLabel").hidden = !problematic;
  }

  function ensureCopyBox(root) {
    let box = root.getElementById("copy");
    if (box) return box;
    const label = document.createElement("div");
    label.id = "copyLabel";
    label.textContent = "Copy these";
    label.style.cssText = "margin-top:6px;color:#605e5c;font-size:12px;";
    box = document.createElement("textarea");
    box.id = "copy";
    box.readOnly = true;
    box.rows = 4;
    box.spellcheck = false;
    box.style.cssText = "width:100%;box-sizing:border-box;margin-top:4px;font:12px/1.4 Consolas,Segoe UI,sans-serif;padding:6px;border:1px solid #c8c6c4;border-radius:4px;resize:vertical;color:#1b1a19;background:#fff;";
    box.addEventListener("focus", () => box.select());
    box.addEventListener("click", () => box.select());
    root.querySelector(".card").append(label, box);
    return box;
  }

  function ensurePanel() {
    let host = document.getElementById("owa-bulk-add-host");
    if (host) return host;
    host = document.createElement("div");
    host.id = "owa-bulk-add-host";
    host.style.cssText = "position:fixed;z-index:2147483647;left:16px;bottom:16px;width:340px;";
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `
      <style>
        .card { font: 13px/1.35 "Segoe UI", sans-serif; background: #fff; color: #1b1a19;
          border: 1px solid #c8c6c4; border-radius: 8px; box-shadow: 0 8px 24px rgba(0,0,0,.18); padding: 10px 12px; }
        .top { display: flex; justify-content: space-between; gap: 8px; align-items: center; }
        strong { font-size: 13px; }
        button { border: 1px solid #c8c6c4; background: #fff; border-radius: 4px; padding: 3px 8px; cursor: pointer; }
        #detail { margin: 4px 0 6px; color: #605e5c; word-break: break-word; }
        #lines { max-height: 240px; overflow: auto; font-size: 12px; color: #605e5c; }
        #lines div { margin: 2px 0; word-break: break-word; }
      </style>
      <div class="card">
        <div class="top"><strong id="title">Participants</strong><button id="stop" type="button">Stop</button></div>
        <div id="detail"></div>
        <div id="lines"></div>
      </div>`;
    shadow.getElementById("stop").addEventListener("click", () => {
      if (bus.state.running) window.__owaBulkAddStop();
      else host.remove();
    });
    document.documentElement.appendChild(host);
    return host;
  }

  async function resetField(start, baseline, mail) {
    if (mail) await dropNewUnresolved(liveInput(start), baseline);
    await prepareField(liveInput(start));
    if (mail) await dropNewUnresolved(liveInput(start), baseline);
    await settle();
  }

  async function attemptAdd(typed, options) {
    const first = findAddPeopleInput();
    if (!first) return { status: "lost" };
    const mail = isMailField(first);
    const baseline = mail ? unresolvedTexts(first) : [];

    await settle();
    if (mail) await removeUnresolvedSame(first, typed);
    await prepareField(liveInput(first));
    if (bus.abort) return { status: "abort" };

    // Every way starts with the first letter and a wait for the balloon.
    // Way 1 pastes the rest at once. Way 2 pastes all but the last two letters and types those.
    let landed = false;
    let item = null;
    for (const mode of ["paste", "tail"]) {
      if (mode === "tail") {
        await resetField(first, baseline, mail);
        if (bus.abort) return { status: "abort" };
        await sleep(350);
      }
      landed = await pasteName(liveInput(first), typed, mode);
      item = landed ? await waitForSuggestion(typed, first, 3000) : null;
      if (item || bus.abort) break;
    }

    if (!item && !bus.abort && mail && options?.surnameOnly) {
      await resetField(first, baseline, mail);
      if (bus.abort) return { status: "abort" };
      const surname = String(typed || "").trim().split(/\s+/)[0] || "";
      if (surname && surname !== String(typed).trim()) {
        await sleep(350);
        if (await pasteName(liveInput(first), surname, "tail")) {
          item = await waitForSuggestion(typed, first, 2800);
        }
      }
    }
    if (bus.abort) return { status: "abort" };

    if (!item) {
      const field = liveInput(first);
      const shown = (field.value || "").trim();
      const detail = !landed
        ? "could not type into the field"
        : !fieldHasName(field, typed)
          ? `paste did not land, field shows “${shown || "empty"}”`
          : collectSuggestions(field).length
            ? "no match"
            : "no people menu";
      await resetField(first, baseline, mail);
      return { status: "miss", detail };
    }

    const added = await chooseSuggestion(item, liveInput(first), listedCount(), typed);
    if (added) {
      if (mail) await dropNewUnresolved(liveInput(first), baseline);
      if ((liveInput(first).value || "").trim()) await prepareField(liveInput(first));
      await settle();
      return { status: "added" };
    }
    await resetField(first, baseline, mail);
    return { status: "miss", detail: "suggestion did not stick" };
  }

  async function runPass(list, pauseMs, label) {
    bus.state.total = list.length;
    for (let index = 0; index < list.length; index += 1) {
      if (bus.abort) {
        bus.state.message = "Stopped";
        return { failed: bus.state.failed.slice(), skipped: bus.state.skipped.slice(), reason: "stopped" };
      }
      const name = list[index];
      bus.state.current = index + 1;
      bus.state.name = name;
      bus.state.message = label;
      const input = findAddPeopleInput();
      if (!input) {
        bus.state.failed.push(name);
        bus.state.message = "Field lost";
        log("The people field disappeared.", "bad");
        return { failed: bus.state.failed.slice(), skipped: bus.state.skipped.slice(), reason: "lost" };
      }
      if (alreadyListed(name)) {
        bus.state.skipped.push(name);
        log(`Skipped, already on the list: ${name}`);
        renderPanel();
        continue;
      }
      const variants = nameVariants(name);
      let addedAs = "";
      let detail = "no people menu";
      for (let attempt = 0; attempt < variants.length; attempt += 1) {
        const typed = variants[attempt].text;
        bus.state.name = attempt === 0 ? name : typed;
        bus.state.message = attempt === 0 ? `${label}, waiting` : `${label}, ${variants[attempt].label}`;
        if (attempt > 0) {
          log(`Trying ${variants[attempt].label}: ${typed}`);
          await sleep(Math.max(350, Math.min(pauseMs, 1200)));
        }
        renderPanel();
        const result = await attemptAdd(typed, { surnameOnly: attempt === 0 });
        if (result.status === "lost") {
          bus.state.failed.push(name);
          bus.state.message = "Field lost";
          log("The people field disappeared.", "bad");
          return { failed: bus.state.failed.slice(), skipped: bus.state.skipped.slice(), reason: "lost" };
        }
        if (result.status === "abort") {
          bus.state.message = "Stopped";
          return { failed: bus.state.failed.slice(), skipped: bus.state.skipped.slice(), reason: "stopped" };
        }
        if (result.status === "added") {
          addedAs = typed;
          break;
        }
        detail = result.detail || detail;
      }
      if (addedAs) {
        bus.state.added.push(name);
        log(addedAs === name ? `Added: ${name}` : `Added: ${name} as ${addedAs}`, "ok");
      } else {
        bus.state.failed.push(name);
        log(`Failed, ${detail}: ${name}`, "bad");
      }
      renderPanel();
      await sleep(pauseMs);
    }
    return { failed: bus.state.failed.slice(), skipped: bus.state.skipped.slice(), reason: "done" };
  }

  async function run(names, options) {
    const pauseMs = Math.min(5000, Math.max(200, Number(options?.pauseMs) || 600));
    bus.abort = false;
    bus.state = {
      running: true,
      current: 0,
      total: names.length,
      name: "",
      added: [],
      skipped: [],
      failed: [],
      message: "Starting",
      log: [],
    };
    ensurePanel();
    renderPanel();

    try {
      await keys("owa-keys.attach");
      log("Pasting each name, then the last letter.");
      const first = await runPass(names, pauseMs, "Adding");
      const again = [...first.failed, ...first.skipped];
      if (!bus.abort && first.reason !== "lost" && again.length) {
        log(`Left over: ${again.join("; ")}`, "bad");
        log(`Running ${again.length} again.`);
        bus.state.failed = [];
        bus.state.skipped = [];
        await runPass(again, pauseMs, "Retrying");
        if (bus.abort) {
          const settled = new Set([...bus.state.added, ...bus.state.failed, ...bus.state.skipped]);
          for (const name of again) {
            if (!settled.has(name)) bus.state.failed.push(name);
          }
        }
      }
    } catch (error) {
      bus.state.message = "Error";
      log(error?.message || String(error), "bad");
    } finally {
      bus.state.running = false;
      if (bus.abort) bus.state.message = "Stopped";
      else if (bus.state.message !== "Field lost" && bus.state.message !== "Error") bus.state.message = "Done";
      bus.abort = false;
      renderPanel();
      try {
        await keys("owa-keys.detach");
      } catch {
        /* Banner already closed. */
      }
    }
  }

  function findTitleInput() {
    const selectors = [
      'input[aria-label="Добавьте название события"]',
      'input[aria-label="Add a title"]',
      'input[aria-label="Add title"]',
      'input[aria-label="Add an event title"]',
    ];
    for (const selector of selectors) {
      const found = [...document.querySelectorAll(selector)].find(isVisible);
      if (found) return found;
    }
    return [...document.querySelectorAll("input[role='textbox']")].find((el) => {
      if (!isVisible(el) || el.getAttribute("autoid") === "_lw_0") return false;
      return /название события|event title|add a title|add title/i.test(el.getAttribute("aria-label") || "");
    }) || null;
  }

  function findLocationInput() {
    const selectors = [
      'input[autoid="_lw_0"]',
      'input[aria-labelledby="MeetingCompose.LocationInputLabel"]',
    ];
    for (const selector of selectors) {
      const found = [...document.querySelectorAll(selector)].find(isVisible);
      if (found) return found;
    }
    return null;
  }

  function findEventBody() {
    const selectors = [
      '[contenteditable="true"][aria-label="Тело события"]',
      '[contenteditable="true"][aria-label="Event body"]',
      '[contenteditable="true"][aria-label="Message body"]',
    ];
    for (const selector of selectors) {
      const found = [...document.querySelectorAll(selector)].find(isVisible);
      if (found) return found;
    }
    return [...document.querySelectorAll('[contenteditable="true"][role="textbox"]')].find((el) => {
      if (!isVisible(el)) return false;
      return /тело события|event body|message body/i.test(el.getAttribute("aria-label") || "");
    }) || null;
  }

  function focusLanded(el) {
    const active = document.activeElement;
    return active === el || (!!active && el.contains(active));
  }

  async function replaceControl(el, text) {
    await realClick(el);
    await sleep(90);
    if (!focusLanded(el)) {
      el.focus();
      await sleep(40);
    }
    if (focusLanded(el)) {
      await keys("owa-keys.chord", { name: "selectAll" });
      await keys("owa-keys.chord", { name: "backspace" });
      await sleep(40);
    }
    if (text) await keys("owa-keys.paste", { text });
    await sleep(80);
    if (el.tagName === "INPUT" && text && !(el.value || "").includes(text.slice(0, Math.min(8, text.length)))) {
      if (focusLanded(el)) {
        await keys("owa-keys.chord", { name: "selectAll" });
        await keys("owa-keys.chord", { name: "backspace" });
      }
      for (const char of Array.from(text)) await keys("owa-keys.char", { char });
    }
  }

  window.__owaFillMeeting = async (details) => {
    if (bus.state.running) return { ok: false, reason: "busy" };
    const titleInput = findTitleInput();
    const locationInput = findLocationInput();
    const body = findEventBody();
    if (!titleInput && !locationInput && !body && !attendeeCount()) return { ok: false, reason: "no-form" };
    const filled = [];
    const missed = [];
    (titleInput ? filled : missed).push("title");
    (locationInput ? filled : missed).push("place");
    (body ? filled : missed).push("body");
    try {
      await keys("owa-keys.attach");
      const removed = await clearAttendees();
      if (titleInput) await replaceControl(titleInput, String(details?.title || ""));
      if (locationInput) await replaceControl(locationInput, String(details?.place || "").slice(0, 255));
      if (body) await replaceControl(body, String(details?.body || ""));
      return { ok: true, filled, missed, removed };
    } catch (error) {
      return { ok: false, reason: "error", error: error?.message || String(error) };
    } finally {
      try {
        await keys("owa-keys.detach");
      } catch {
        /* Banner already closed. */
      }
    }
  };

  function readingPane() {
    const panes = [...document.querySelectorAll('[role="region"], ._rp_k')].filter((el) => {
      return /панель чтения|reading pane/i.test(el.getAttribute("aria-label") || "") || el.classList.contains("_rp_k");
    });
    return panes.find(isVisible) || null;
  }

  function messageMarkers(root) {
    if (!root?.querySelectorAll) return [];
    return [...root.querySelectorAll("[aria-label]")].filter((el) => {
      const label = el.getAttribute("aria-label") || "";
      return /^(свернутое содержимое сообщения|развернутое содержимое сообщения|collapsed message content|expanded message content)/i.test(label);
    });
  }

  function tightRoot(start, pane, countIn) {
    let node = start;
    let best = start;
    while (node && node !== pane) {
      const count = countIn(node);
      if (count >= 1 && count <= 2) best = node;
      if (count > 2) break;
      node = node.parentElement;
    }
    return best;
  }

  function conversationItems(pane) {
    const items = [];
    const seen = new Set();
    for (const marker of messageMarkers(pane)) {
      const item = tightRoot(marker, pane, (node) => messageMarkers(node).length);
      if (!item || seen.has(item)) continue;
      seen.add(item);
      items.push(item);
    }
    return items;
  }

  function withHeader(item) {
    if (!item) return item;
    if (recipientNames(item).length) return item;
    const prev = item.previousElementSibling;
    if (prev && !messageMarkers(prev).length && recipientNames(prev).length) return prev;
    const parent = item.parentElement;
    if (parent && messageMarkers(parent).length <= 2 && recipientNames(parent).length) return parent;
    return item;
  }

  function expandMessageButton(item) {
    return [...item.querySelectorAll("button")].find((button) => {
      if (!isVisible(button)) return false;
      const label = `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""}`.trim();
      return /^(развернуть|expand)\b/i.test(label) && !/беседу|conversation|все|all/i.test(label);
    }) || null;
  }

  function cleanRecipient(text) {
    return String(text || "").replace(/\s+/g, " ").replace(/[;,\s]+$/g, "").trim();
  }

  function isSelf(name) {
    const tokens = String(name || "").toLowerCase().split(/\s+/);
    return tokens.includes("землянский") && tokens.includes("сергей");
  }

  function dropSelf(names) {
    const kept = [];
    let skippedSelf = false;
    for (const name of names) {
      if (isSelf(name)) skippedSelf = true;
      else kept.push(name);
    }
    return { names: kept, skippedSelf };
  }

  function recipientNames(root) {
    const wells = [...root.querySelectorAll("[id], [aria-label]")].filter((el) => {
      if (el.id === "ItemHeader.ToContainer" || el.id === "ItemHeader.CcContainer") return true;
      return /^(получатели|recipients)\b/i.test(el.getAttribute("aria-label") || "");
    });
    const names = [];
    const push = (text) => {
      const name = cleanRecipient(String(text || "").replace(/\s+и еще\s+\d+.*$/i, "").replace(/\s+and\s+\d+\s+more.*$/i, ""));
      if (name.length > 1 && !/^(кому|копия|to|cc|получатели|recipients)$/i.test(name) && !names.includes(name)) {
        names.push(name);
      }
    };
    for (const well of wells) {
      const precise = [...well.querySelectorAll('[autoid="_pe_o"]')];
      const chips = precise.length ? precise : [...well.querySelectorAll('[autoid="_pe_b"]')];
      if (chips.length) {
        for (const chip of chips) push(chip.textContent);
        continue;
      }
      const raw = well.getAttribute("aria-label") || well.textContent || "";
      const body = raw.replace(/^(получатели|recipients|кому|копия|to|cc)\s*[:：-]?\s*/i, "");
      for (const part of body.split(/[;\n\r]+/)) push(part);
    }
    return names;
  }

  function moreRecipientsButton(root) {
    return [...root.querySelectorAll("button")].find((button) => {
      if (!isVisible(button)) return false;
      const label = `${button.getAttribute("aria-label") || ""} ${button.getAttribute("title") || ""}`;
      return /другие получатели|more recipients|показать получател|show recipients|список получател/i.test(label);
    }) || null;
  }

  async function expandRecipients(root) {
    for (let guard = 0; guard < 8; guard += 1) {
      const button = moreRecipientsButton(root);
      if (!button) return;
      const before = recipientNames(root).length;
      button.click();
      const deadline = Date.now() + 700;
      while (Date.now() < deadline && recipientNames(root).length <= before) await sleep(70);
      if (recipientNames(root).length <= before) {
        try {
          await realClick(button);
          await sleep(200);
        } catch {
          return;
        }
      }
      if (recipientNames(root).length <= before) return;
    }
  }

  function meetingPeople() {
    const names = [];
    const push = (text) => {
      const name = cleanRecipient(text);
      if (name.length > 1 && !names.includes(name)) names.push(name);
    };
    for (const row of document.querySelectorAll('[autoid="_cm_g"]')) {
      const label = row.querySelector('[autoid="_pe_o"]');
      if (label && isVisible(label)) push(label.textContent);
    }
    if (!names.length) return names;
    for (const card of document.querySelectorAll('[autoid="_pe_n"]')) {
      if (card.closest('[autoid="_cm_g"]')) continue;
      const role = (card.querySelector('[autoid="_pe_p"]')?.textContent || "").trim();
      const label = card.querySelector('[autoid="_pe_o"]');
      if (label && isVisible(label) && /организатор|organizer/i.test(role)) push(label.textContent);
    }
    return names;
  }

  async function topMailItem(pane) {
    let items = conversationItems(pane);
    let item = items[0] || null;
    if (item && !recipientNames(item).length) {
      const button = expandMessageButton(item);
      if (button) {
        button.click();
        const deadline = Date.now() + 1500;
        while (Date.now() < deadline) {
          items = conversationItems(pane);
          item = items[0] || item;
          if (recipientNames(item).length) break;
          await sleep(80);
        }
      }
    }
    items = conversationItems(pane);
    if (items[0]) return withHeader(items[0]);
    const well = [...pane.querySelectorAll("[id]")].find((el) => {
      return el.id === "ItemHeader.ToContainer" || el.id === "ItemHeader.CcContainer";
    });
    if (well) {
      return withHeader(tightRoot(well, pane, (node) => {
        return [...node.querySelectorAll("[id]")].filter((el) => {
          return el.id === "ItemHeader.ToContainer" || el.id === "ItemHeader.CcContainer";
        }).length;
      }));
    }
    return withHeader(item);
  }

  async function grabTopMail() {
    const pane = readingPane();
    if (!pane) return { ok: false, reason: "no-mail" };
    const message = await topMailItem(pane);
    if (!message) return { ok: false, reason: "no-mail" };
    await expandRecipients(message);
    const names = recipientNames(message);
    if (!names.length) return { ok: false, reason: "no-recipients" };
    const kept = dropSelf(names);
    if (!kept.names.length) return { ok: false, reason: "only-self" };
    return { ok: true, names: kept.names, source: "mail", skippedSelf: kept.skippedSelf };
  }

  window.__owaGrabRecipients = async () => {
    const pane = readingPane();
    if (pane) return grabTopMail();
    const meeting = meetingPeople();
    if (meeting.length) {
      const kept = dropSelf(meeting);
      if (!kept.names.length) return { ok: false, reason: "only-self" };
      return { ok: true, names: kept.names, source: "meeting", skippedSelf: kept.skippedSelf };
    }
    return { ok: false, reason: "no-mail" };
  };

  window.__owaBulkAddStart = (names, options) => {
    if (!findAddPeopleInput()) return { ok: false, reason: "no-input" };
    if (bus.state.running) return { ok: false, reason: "busy" };
    const list = (names || []).map((name) => String(name).trim()).filter(Boolean);
    if (!list.length) return { ok: false, reason: "empty" };
    run(list, options);
    return { ok: true, total: list.length };
  };

  window.__owaBulkAddStop = () => {
    if (!bus.state.running) return { ok: true };
    bus.abort = true;
    bus.state.message = "Stopping";
    renderPanel();
    return { ok: true };
  };

  window.__owaBulkAddStatus = () => publicStatus();
})();

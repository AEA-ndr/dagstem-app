(function () {
  "use strict";

  const Core = window.DagStemCore;
  const STORAGE_KEY = "dagstem_offline_tasks_v1";
  const PREFS_KEY = "dagstem_offline_prefs_v1";

  let tasks = loadTasks();
  let prefs = loadPrefs();
  let activeTab = "today"; // "today" | "tomorrow" | "upcoming"
  let activeReminderTaskId = null;
  let firedReminders = new Set();
  let toastTimer = null;

  // --- DOM ---
  const clockEl = document.getElementById("live-clock");
  const greetingEl = document.getElementById("greeting-title");
  const todayLabelEl = document.getElementById("today-label");
  const progressHeadlineEl = document.getElementById("progress-headline");
  const progressSubEl = document.getElementById("progress-sub");
  const progressRatioEl = document.getElementById("progress-ratio");
  const progressFillEl = document.getElementById("progress-bar-fill");

  const badgeTodayEl = document.getElementById("badge-today");
  const badgeTomorrowEl = document.getElementById("badge-tomorrow");
  const badgeUpcomingEl = document.getElementById("badge-upcoming");
  const tasksContainerEl = document.getElementById("tasks-container");

  const quickInputEl = document.getElementById("quick-input");
  const parsePreviewEl = document.getElementById("parse-preview");
  const micBtn = document.getElementById("mic-btn");
  const toastEl = document.getElementById("toast");

  const reminderBannerEl = document.getElementById("reminder-banner");
  const reminderTimeEl = document.getElementById("reminder-banner-time");
  const reminderTitleEl = document.getElementById("reminder-banner-title");

  const taskModalEl = document.getElementById("task-modal");
  const taskModalTitleEl = document.getElementById("task-modal-title");
  const taskFormEl = document.getElementById("task-form");
  const taskIdInput = document.getElementById("task-id-input");
  const taskTitleInput = document.getElementById("task-title-input");
  const taskDateInput = document.getElementById("task-date-input");
  const taskTimeInput = document.getElementById("task-time-input");
  const taskReminderInput = document.getElementById("task-reminder-input");
  const taskRepeatInput = document.getElementById("task-repeat-input");

  const settingsModalEl = document.getElementById("settings-modal");
  const settingsLangEl = document.getElementById("settings-lang");

  // --- Persistence ---
  function loadTasks() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (_) {}
    return [];
  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
    } catch (_) {
      showToast("Opslaan mislukt (opslag vol).");
    }
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) return Object.assign({ lang: "nl-BE" }, JSON.parse(raw));
    } catch (_) {}
    return { lang: "nl-BE" };
  }

  function savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
  }

  // --- Helpers ---
  function todayKey() {
    return Core.toDateKey(new Date());
  }

  function tomorrowKey() {
    return Core.addDays(todayKey(), 1);
  }

  function isDoneOnDate(task, dateKey) {
    if (task.repeatDaily) {
      return Array.isArray(task.completedDates) && task.completedDates.includes(dateKey);
    }
    return Boolean(task.done);
  }

  function toggleTaskOnDate(task, dateKey) {
    if (task.repeatDaily) {
      if (!Array.isArray(task.completedDates)) task.completedDates = [];
      const idx = task.completedDates.indexOf(dateKey);
      if (idx >= 0) task.completedDates.splice(idx, 1);
      else task.completedDates.push(dateKey);
    } else {
      task.done = !task.done;
    }
    saveTasks();
    render();
  }

  function tasksForDate(dateKey) {
    return tasks
      .filter((t) => t.repeatDaily || t.date === dateKey)
      .map((t) => Object.assign({}, t, { _viewDate: dateKey, _done: isDoneOnDate(t, dateKey) }));
  }

  function overdueTasks(today) {
    return tasks
      .filter((t) => !t.repeatDaily && !t.done && t.date < today)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99:99").localeCompare(b.time || "99:99"))
      .map((t) => Object.assign({}, t, { _viewDate: t.date, _done: false }));
  }

  function upcomingTasks(afterDate) {
    return tasks
      .filter((t) => !t.repeatDaily && t.date > afterDate)
      .sort((a, b) => a.date.localeCompare(b.date) || (a.time || "99:99").localeCompare(b.time || "99:99"))
      .map((t) => Object.assign({}, t, { _viewDate: t.date, _done: Boolean(t.done) }));
  }

  function formatDateHeading(dateKey) {
    const today = todayKey();
    const tomorrow = tomorrowKey();
    const d = Core.parseDateKey(dateKey);
    const nice = d.toLocaleDateString("nl-BE", { weekday: "long", day: "numeric", month: "long" });
    if (dateKey === today) return `Vandaag — ${nice}`;
    if (dateKey === tomorrow) return `Morgen — ${nice}`;
    return nice;
  }

  function escapeHtml(str) {
    return String(str || "").replace(/[&<>"']/g, (c) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    }[c]));
  }

  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), 2800);
  }

  function playChime() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      [523.25, 659.25, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.14);
        gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.14 + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.14);
        osc.stop(ctx.currentTime + i * 0.14 + 0.48);
      });
    } catch (_) {}
  }

  // --- Clock & In-App Reminder Poller ---
  function updateClockAndReminders() {
    const now = new Date();
    const h = now.getHours();
    clockEl.textContent = now.toLocaleTimeString("nl-BE", { hour: "2-digit", minute: "2-digit" });
    if (h < 12) greetingEl.textContent = "Goedemorgen";
    else if (h < 18) greetingEl.textContent = "Goedemiddag";
    else greetingEl.textContent = "Goedenavond";

    todayLabelEl.textContent = now.toLocaleDateString("nl-BE", {
      weekday: "long",
      day: "numeric",
      month: "long",
    });

    // Check due reminders for today while app is open
    const today = Core.toDateKey(now);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const todayList = tasksForDate(today);
    for (const t of todayList) {
      if (t._done || !t.time) continue;
      const [th, tm] = t.time.split(":").map(Number);
      const taskMins = th * 60 + tm;
      const lead = Number(t.reminder) || 10;
      const fireKey = `${t.id}-${today}-${t.time}`;
      if (nowMins >= taskMins - lead && nowMins <= taskMins + 2 && !firedReminders.has(fireKey)) {
        firedReminders.add(fireKey);
        showReminderBanner(t);
        break;
      }
    }
  }

  function showReminderBanner(task) {
    activeReminderTaskId = task.id;
    reminderTimeEl.textContent = task.time || "Nu";
    reminderTitleEl.textContent = task.title;
    reminderBannerEl.classList.remove("hidden");
    playChime();
  }

  // --- Render ---
  function renderTaskCard(t, allowQuickTime) {
    const quickTimes =
      allowQuickTime && !t.time && !t._done
        ? `<div class="quick-time-row">
            <span class="section-hint">Plan in:</span>
            <button type="button" class="quick-chip" data-action="quick-mins" data-id="${t.id}" data-mins="30">+30 min</button>
            <button type="button" class="quick-chip" data-action="quick-mins" data-id="${t.id}" data-mins="60">+1 uur</button>
            <button type="button" class="quick-chip" data-action="set-time" data-id="${t.id}" data-time="14:00">14:00</button>
            <button type="button" class="quick-chip" data-action="set-time" data-id="${t.id}" data-time="17:00">17:00</button>
          </div>`
        : "";

    return `
      <article class="task-card">
        <div class="task-row">
          <button type="button" class="check-btn ${t._done ? "done" : ""}"
            data-action="toggle" data-id="${t.id}" data-date="${t._viewDate}" aria-label="Markeer als klaar">
            ${t._done ? "✓" : ""}
          </button>
          <div class="task-body">
            <div class="task-meta-row">
              ${t.time ? `<span class="time-chip">${t.time}</span>` : ""}
              ${t.repeatDaily ? `<span class="repeat-chip">🔁 Elke dag</span>` : ""}
              ${t.source === "calendar" ? `<span class="cal-chip">📅 Agenda</span>` : ""}
            </div>
            <p class="task-title ${t._done ? "done" : ""}">${escapeHtml(t.title)}</p>
            ${
              t.time
                ? `<p class="task-sub">🔔 Herinnering ${t.reminder || 10} min vooraf</p>`
                : `<p class="task-sub">Geen uur ingesteld</p>`
            }
          </div>
          <div class="task-actions">
            ${
              t.time
                ? `<button type="button" class="mini-icon-btn" data-action="ics" data-id="${t.id}" data-date="${t._viewDate}" title="Zet in Apple Agenda">📅</button>`
                : ""
            }
            <button type="button" class="mini-icon-btn" data-action="edit" data-id="${t.id}" title="Bewerken">✏️</button>
            <button type="button" class="mini-icon-btn" data-action="delete" data-id="${t.id}" title="Verwijderen">🗑️</button>
          </div>
        </div>
        ${quickTimes}
      </article>
    `;
  }

  function render() {
    const today = todayKey();
    const tomorrow = tomorrowKey();
    const todayItems = tasksForDate(today);
    const tomorrowItems = tasksForDate(tomorrow);
    const overdueItems = overdueTasks(today);
    const upcomingItems = upcomingTasks(today);

    // Update Progress Card (always reflects Today's morning overview)
    const totalToday = todayItems.length;
    const doneToday = todayItems.filter((t) => t._done).length;
    const leftToday = totalToday - doneToday;
    progressRatioEl.textContent = `${doneToday}/${totalToday}`;
    progressFillEl.style.width = totalToday ? `${Math.round((doneToday / totalToday) * 100)}%` : "0%";
    if (totalToday === 0) {
      progressHeadlineEl.textContent = "Nog geen taken voor vandaag";
      progressSubEl.textContent = "Spreek of typ onderaan wat je vandaag wilt onthouden.";
    } else if (leftToday === 0) {
      progressHeadlineEl.textContent = "Alles voor vandaag is klaar! 🎉";
      progressSubEl.textContent = `${totalToday} van ${totalToday} taken afgevinkt.`;
    } else {
      progressHeadlineEl.textContent = `Nog ${leftToday} ${leftToday === 1 ? "taak" : "taken"} vandaag`;
      progressSubEl.textContent = "Tik op 📅 om herinneringen in je Apple Agenda te zetten.";
    }

    // Tab Badges
    badgeTodayEl.textContent = leftToday + overdueItems.length;
    badgeTomorrowEl.textContent = tomorrowItems.filter((t) => !t._done).length;
    badgeUpcomingEl.textContent = upcomingItems.filter((t) => !t._done).length;

    // Active tab highlight
    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const isActive = btn.dataset.tab === activeTab;
      btn.classList.toggle("active", isActive);
      btn.setAttribute("aria-selected", String(isActive));
    });

    // Render Tab Body
    let html = "";

    if (activeTab === "today") {
      if (overdueItems.length) {
        html += `
          <div class="section-heading">
            <h2>Nog open van eerder</h2>
            <span class="section-hint">${overdueItems.length} open</span>
          </div>
          <div class="task-list">
            ${overdueItems.map((t) => renderTaskCard(t, false)).join("")}
          </div>
        `;
      }

      const scheduled = todayItems
        .filter((t) => t.time)
        .sort((a, b) => Number(a._done) - Number(b._done) || a.time.localeCompare(b.time));
      const unscheduled = todayItems
        .filter((t) => !t.time)
        .sort((a, b) => Number(a._done) - Number(b._done));

      html += `
        <div class="section-heading">
          <h2>Vandaag op je agenda</h2>
          <span class="section-hint">${scheduled.length} gepland</span>
        </div>
      `;

      if (scheduled.length) {
        html += `<div class="task-list">${scheduled.map((t) => renderTaskCard(t, false)).join("")}</div>`;
      } else {
        html += `
          <div class="empty-card">
            <div class="emoji">☀️</div>
            <p><strong>Nog niets met een uur voor vandaag.</strong></p>
            <p class="muted">Spreek of typ onderaan bv. “Om 10 uur dokter bellen”.</p>
          </div>
        `;
      }

      if (unscheduled.length) {
        html += `
          <div class="section-heading" style="margin-top:6px;">
            <h2>Nog in te plannen vandaag</h2>
            <span class="section-hint">${unscheduled.length}</span>
          </div>
          <div class="task-list">${unscheduled.map((t) => renderTaskCard(t, true)).join("")}</div>
        `;
      }
    } else if (activeTab === "tomorrow") {
      const sorted = tomorrowItems.sort(
        (a, b) => Number(a._done) - Number(b._done) || (a.time || "99:99").localeCompare(b.time || "99:99")
      );
      html += `
        <div class="section-heading">
          <h2>${formatDateHeading(tomorrow)}</h2>
          <span class="section-hint">${sorted.length} taken</span>
        </div>
      `;
      if (sorted.length) {
        html += `<div class="task-list">${sorted.map((t) => renderTaskCard(t, false)).join("")}</div>`;
      } else {
        html += `
          <div class="empty-card">
            <div class="emoji">🌤️</div>
            <p><strong>Nog niets gepland voor morgen.</strong></p>
            <p class="muted">Typ bv. “Morgen om 11u boodschappen doen”.</p>
          </div>
        `;
      }
    } else {
      // Upcoming grouped by date
      const recurring = tasks.filter((t) => t.repeatDaily);
      if (recurring.length) {
        html += `
          <div class="section-heading">
            <h2>Vaste dagelijkse taken</h2>
            <span class="section-hint">Elke ochtend klaar</span>
          </div>
          <div class="task-list">
            ${recurring
              .map((t) => renderTaskCard(Object.assign({}, t, { _viewDate: today, _done: isDoneOnDate(t, today) }), false))
              .join("")}
          </div>
        `;
      }

      html += `
        <div class="section-heading" style="margin-top:6px;">
          <h2>Komende dagen</h2>
          <span class="section-hint">${upcomingItems.length} gepland</span>
        </div>
      `;

      if (!upcomingItems.length) {
        html += `
          <div class="empty-card">
            <div class="emoji">🗓️</div>
            <p><strong>Nog geen afspraken voor de komende dagen.</strong></p>
            <p class="muted">Zeg bv. “Vrijdag om 14u30 tandarts” of tik op ＋ bovenaan.</p>
          </div>
        `;
      } else {
        const grouped = new Map();
        for (const item of upcomingItems) {
          if (!grouped.has(item.date)) grouped.set(item.date, []);
          grouped.get(item.date).push(item);
        }
        for (const [dKey, list] of grouped.entries()) {
          html += `<div class="day-group-label">${formatDateHeading(dKey)}</div>`;
          html += `<div class="task-list">${list.map((t) => renderTaskCard(t, false)).join("")}</div>`;
        }
      }
    }

    tasksContainerEl.innerHTML = html;
  }

  // --- ICS Export ---
  function downloadIcs(taskList, filename) {
    const exportable = taskList.filter((t) => t.time && !t._done);
    if (!exportable.length) {
      showToast("Geen openstaande taken met uur om te exporteren.");
      return;
    }
    const ics = Core.buildIcsContent(
      exportable.map((t) => Object.assign({}, t, { date: t._viewDate || t.date }))
    );
    const blob = new Blob([ics], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`📅 ${exportable.length} ${exportable.length === 1 ? "herinnering" : "herinneringen"} klaar voor Apple Agenda.`);
  }

  // --- Quick Input & Parse Preview ---
  function updateParsePreview() {
    const parsed = Core.parseDutchInput(quickInputEl.value, new Date());
    if (!parsed.length) {
      parsePreviewEl.classList.add("hidden");
      parsePreviewEl.innerHTML = "";
      return;
    }
    const today = todayKey();
    const tomorrow = tomorrowKey();
    parsePreviewEl.classList.remove("hidden");
    parsePreviewEl.innerHTML = parsed
      .map((item) => {
        const dayTag = item.repeatDaily
          ? "🔁 Elke dag"
          : item.date === today
          ? "Vandaag"
          : item.date === tomorrow
          ? "Morgen"
          : item.date;
        return `<span class="preview-chip"><strong>${dayTag}${item.time ? " " + item.time : ""}</strong> · ${escapeHtml(item.title)}</span>`;
      })
      .join("");
  }

  function submitQuickInput() {
    const parsed = Core.parseDutchInput(quickInputEl.value, new Date());
    if (!parsed.length) {
      showToast("Typ of spreek eerst een taak in.");
      return;
    }
    const defaultDate = activeTab === "tomorrow" ? tomorrowKey() : todayKey();
    const today = todayKey();
    parsed.forEach((item) => {
      // If user is on "Morgen" tab and didn't specify a date word, default to tomorrow
      const dateVal =
        activeTab === "tomorrow" && item.date === today && !/\bvandaag\b/i.test(quickInputEl.value)
          ? defaultDate
          : item.date;
      tasks.push({
        id: Date.now() + Math.floor(Math.random() * 10000),
        title: item.title,
        date: dateVal,
        time: item.time,
        reminder: 10,
        repeatDaily: item.repeatDaily,
        done: false,
        completedDates: [],
      });
    });
    saveTasks();
    quickInputEl.value = "";
    updateParsePreview();
    render();
    showToast(`${parsed.length} ${parsed.length === 1 ? "taak" : "taken"} opgeslagen ✓`);
  }

  // --- Speech Recognition (HTTPS on iPhone Safari / Chrome) ---
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let recognition = null;
  let listening = false;

  micBtn.addEventListener("click", () => {
    if (!SpeechRecognition) {
      showToast("Gebruik het microfoontje op je iPhone-klavier om te dicteren.");
      quickInputEl.focus();
      return;
    }
    if (listening && recognition) {
      recognition.stop();
      return;
    }
    recognition = new SpeechRecognition();
    recognition.lang = prefs.lang || "nl-BE";
    recognition.interimResults = true;
    recognition.onstart = () => {
      listening = true;
      micBtn.classList.add("listening");
    };
    recognition.onresult = (e) => {
      quickInputEl.value = Array.from(e.results)
        .map((r) => r[0].transcript)
        .join(" ");
      updateParsePreview();
    };
    recognition.onerror = () => {
      showToast("Microfoon niet beschikbaar — gebruik je iPhone-klavier dictatie.");
    };
    recognition.onend = () => {
      listening = false;
      micBtn.classList.remove("listening");
    };
    try {
      recognition.start();
    } catch (_) {
      showToast("Kon microfoon niet starten.");
    }
  });

  // --- Event Wiring ---
  quickInputEl.addEventListener("input", updateParsePreview);
  quickInputEl.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      submitQuickInput();
    }
  });
  document.getElementById("quick-add-btn").addEventListener("click", submitQuickInput);

  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeTab = btn.dataset.tab;
      render();
    });
  });

  tasksContainerEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const task = tasks.find((t) => t.id === id);
    if (!task) return;

    const action = btn.dataset.action;
    if (action === "toggle") {
      toggleTaskOnDate(task, btn.dataset.date || todayKey());
    } else if (action === "delete") {
      tasks = tasks.filter((t) => t.id !== id);
      saveTasks();
      render();
      showToast("Taak verwijderd");
    } else if (action === "ics") {
      downloadIcs([Object.assign({}, task, { _viewDate: btn.dataset.date || task.date, _done: false })], `dagstem-${task.id}.ics`);
    } else if (action === "quick-mins") {
      const d = new Date(Date.now() + Number(btn.dataset.mins) * 60000);
      task.time = `${Core.pad2(d.getHours())}:${Core.pad2(d.getMinutes())}`;
      saveTasks();
      render();
      showToast(`Ingepland om ${task.time}`);
    } else if (action === "set-time") {
      task.time = btn.dataset.time;
      saveTasks();
      render();
      showToast(`Ingepland om ${task.time}`);
    } else if (action === "edit") {
      openTaskModal(task);
    }
  });

  // --- Add/Edit Modal ---
  function openTaskModal(task) {
    if (task) {
      taskModalTitleEl.textContent = "Taak aanpassen";
      taskIdInput.value = String(task.id);
      taskTitleInput.value = task.title;
      taskDateInput.value = task.date || todayKey();
      taskTimeInput.value = task.time || "";
      taskReminderInput.value = String(task.reminder || 10);
      taskRepeatInput.checked = Boolean(task.repeatDaily);
    } else {
      taskModalTitleEl.textContent = "Nieuwe taak";
      taskIdInput.value = "";
      taskTitleInput.value = "";
      taskDateInput.value = activeTab === "tomorrow" ? tomorrowKey() : todayKey();
      taskTimeInput.value = "";
      taskReminderInput.value = "10";
      taskRepeatInput.checked = false;
    }
    taskModalEl.classList.remove("hidden");
    taskTitleInput.focus();
  }

  function closeTaskModal() {
    taskModalEl.classList.add("hidden");
  }

  document.getElementById("open-add-modal-btn").addEventListener("click", () => openTaskModal(null));
  document.getElementById("task-modal-close").addEventListener("click", closeTaskModal);
  document.getElementById("task-cancel-btn").addEventListener("click", closeTaskModal);
  document.getElementById("task-clear-time-btn").addEventListener("click", () => {
    taskTimeInput.value = "";
  });

  taskFormEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const title = taskTitleInput.value.trim();
    if (!title) return;
    const idVal = taskIdInput.value ? Number(taskIdInput.value) : null;
    if (idVal) {
      const t = tasks.find((x) => x.id === idVal);
      if (t) {
        t.title = title;
        t.date = taskDateInput.value || todayKey();
        t.time = taskTimeInput.value;
        t.reminder = Number(taskReminderInput.value) || 10;
        t.repeatDaily = taskRepeatInput.checked;
      }
      showToast("Taak bijgewerkt ✓");
    } else {
      tasks.push({
        id: Date.now() + Math.floor(Math.random() * 10000),
        title,
        date: taskDateInput.value || todayKey(),
        time: taskTimeInput.value,
        reminder: Number(taskReminderInput.value) || 10,
        repeatDaily: taskRepeatInput.checked,
        done: false,
        completedDates: [],
      });
      showToast("Taak toegevoegd ✓");
    }
    saveTasks();
    render();
    closeTaskModal();
  });

  // --- Reminder Banner Actions ---
  document.getElementById("sim-reminder-btn").addEventListener("click", () => {
    const todayItems = tasksForDate(todayKey());
    const cand = todayItems.find((t) => !t._done && t.time) || todayItems.find((t) => !t._done);
    if (!cand) {
      playChime();
      showToast("🔔 Geluid werkt! Voeg een taak toe om een melding te simuleren.");
      return;
    }
    showReminderBanner(cand);
  });

  document.getElementById("reminder-ack-btn").addEventListener("click", () => {
    reminderBannerEl.classList.add("hidden");
  });

  document.getElementById("reminder-snooze-btn").addEventListener("click", () => {
    const t = tasks.find((x) => x.id === activeReminderTaskId);
    if (t && t.time) {
      t.time = Core.addMinutesToTime(t.time, 10);
      saveTasks();
      render();
      showToast(`Verzet naar ${t.time} (+10 min)`);
    }
    reminderBannerEl.classList.add("hidden");
  });

  document.getElementById("reminder-done-btn").addEventListener("click", () => {
    const t = tasks.find((x) => x.id === activeReminderTaskId);
    if (t) toggleTaskOnDate(t, todayKey());
    reminderBannerEl.classList.add("hidden");
  });

  // --- Export Current View to Apple Calendar ---
  document.getElementById("export-view-ics-btn").addEventListener("click", () => {
    if (activeTab === "today") {
      downloadIcs(tasksForDate(todayKey()), `dagstem-${todayKey()}.ics`);
    } else if (activeTab === "tomorrow") {
      downloadIcs(tasksForDate(tomorrowKey()), `dagstem-${tomorrowKey()}.ics`);
    } else {
      downloadIcs(upcomingTasks(todayKey()), "dagstem-komend.ics");
    }
  });

  // --- Settings & Backup Modal ---
  settingsLangEl.value = prefs.lang || "nl-BE";
  document.getElementById("open-settings-btn").addEventListener("click", () => {
    settingsModalEl.classList.remove("hidden");
  });
  document.getElementById("settings-close-btn").addEventListener("click", () => {
    settingsModalEl.classList.add("hidden");
  });
  settingsLangEl.addEventListener("change", () => {
    prefs.lang = settingsLangEl.value;
    savePrefs();
    showToast(`Spraaktaal ingesteld op ${prefs.lang}`);
  });

  document.getElementById("export-all-ics-btn").addEventListener("click", () => {
    const allOpen = tasks
      .filter((t) => t.time && (t.repeatDaily || !t.done))
      .map((t) => Object.assign({}, t, { _viewDate: t.repeatDaily ? todayKey() : t.date, _done: false }));
    downloadIcs(allOpen, "dagstem-alles.ics");
  });

  document.getElementById("backup-json-btn").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify({ version: 1, tasks }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dagstem-backup-${todayKey()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast("Back-up gedownload ✓");
  });

  document.getElementById("restore-json-input").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result || "{}"));
        if (!Array.isArray(data.tasks)) throw new Error("Ongeldig bestand");
        tasks = data.tasks;
        saveTasks();
        render();
        settingsModalEl.classList.add("hidden");
        showToast(`${tasks.length} taken hersteld uit back-up ✓`);
      } catch (_) {
        showToast("Kon back-upbestand niet lezen.");
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  document.getElementById("clear-done-btn").addEventListener("click", () => {
    const before = tasks.length;
    tasks = tasks.filter((t) => t.repeatDaily || !t.done);
    saveTasks();
    render();
    settingsModalEl.classList.add("hidden");
    showToast(`${before - tasks.length} afgeronde taken gewist`);
  });

  // --- Calendar Sync (#sync= from Apple Shortcuts) & .ics Import ---
  const lastSyncLabelEl = document.getElementById("last-sync-label");

  function updateLastSyncLabel() {
    if (!lastSyncLabelEl) return;
    if (prefs.lastCalendarSync) {
      lastSyncLabelEl.textContent = `Laatste sync: ${prefs.lastCalendarSync}`;
    } else {
      lastSyncLabelEl.textContent = "Nog niet gesynct via Apple Opdrachten.";
    }
  }

  function mergeCalendarEvents(incomingEvents, replaceUpcoming) {
    const today = todayKey();
    const existingDoneKeys = new Set(
      tasks.filter((t) => t.source === "calendar" && t.done && t.syncKey).map((t) => t.syncKey)
    );

    if (replaceUpcoming) {
      // Keep all manual/spoken tasks, recurring tasks, and past/completed calendar items
      tasks = tasks.filter(
        (t) => t.source !== "calendar" || t.done || (t.date && t.date < today)
      );
    }

    const existingKeys = new Set(tasks.filter((t) => t.syncKey).map((t) => t.syncKey));
    let added = 0;

    for (const ev of incomingEvents) {
      if (!ev || !ev.date || !ev.title) continue;
      if (existingKeys.has(ev.syncKey)) continue;
      tasks.push({
        id: Date.now() + Math.floor(Math.random() * 100000) + added,
        title: ev.title,
        date: ev.date,
        time: ev.time || "",
        reminder: 10,
        repeatDaily: false,
        done: existingDoneKeys.has(ev.syncKey),
        completedDates: [],
        source: "calendar",
        syncKey: ev.syncKey,
      });
      existingKeys.add(ev.syncKey);
      added += 1;
    }

    const now = new Date();
    prefs.lastCalendarSync = now.toLocaleString("nl-BE", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
    savePrefs();
    saveTasks();
    updateLastSyncLabel();
    render();
    return added;
  }

  function processSyncHash() {
    const hash = window.location.hash || "";
    const match = hash.match(/^#sync=(.*)$/i);
    if (!match) return;
    try {
      const decoded = decodeURIComponent(match[1].replace(/\+/g, " "));
      const events = Core.parseSyncPayload(decoded);
      const count = mergeCalendarEvents(events, true);
      showToast(
        events.length
          ? `📅 ${count} agenda-${count === 1 ? "afspraak" : "afspraken"} gesynct ✓`
          : "📅 Agenda gesynct (geen komende afspraken gevonden)."
      );
    } catch (_) {
      showToast("Kon agenda-sync niet lezen.");
    }
    try {
      history.replaceState(null, "", window.location.pathname + window.location.search);
    } catch (_) {}
  }

  window.addEventListener("hashchange", processSyncHash);

  const importIcsInput = document.getElementById("import-ics-input");
  if (importIcsInput) {
    importIcsInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const events = Core.parseIcsContent(String(reader.result || ""));
        const added = mergeCalendarEvents(events, false);
        settingsModalEl.classList.add("hidden");
        showToast(
          added
            ? `📅 ${added} ${added === 1 ? "afspraak" : "afspraken"} geïmporteerd ✓`
            : "Geen nieuwe afspraken gevonden in .ics-bestand."
        );
      };
      reader.readAsText(file);
      e.target.value = "";
    });
  }

  // --- Register Service Worker for Offline iPhone Support ---
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    });
  }

  updateLastSyncLabel();
  processSyncHash();
  updateClockAndReminders();
  setInterval(updateClockAndReminders, 20000);
  render();
})();

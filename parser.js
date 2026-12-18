(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.DagStemCore = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const WEEKDAYS = {
    zondag: 0,
    maandag: 1,
    dinsdag: 2,
    woensdag: 3,
    donderdag: 4,
    vrijdag: 5,
    zaterdag: 6,
  };

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseDateKey(dateKey) {
    const [y, m, d] = dateKey.split("-").map(Number);
    return new Date(y, m - 1, d, 12, 0, 0, 0);
  }

  function addDays(dateKey, days) {
    const d = parseDateKey(dateKey);
    d.setDate(d.getDate() + days);
    return toDateKey(d);
  }

  function addMinutesToTime(hhmm, mins) {
    const [h, m] = hhmm.split(":").map(Number);
    const total = ((h * 60 + m + mins) % 1440 + 1440) % 1440;
    return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
  }

  function addMinutesToDate(baseDate, mins) {
    const d = new Date(baseDate.getTime() + mins * 60000);
    return {
      date: toDateKey(d),
      time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    };
  }

  function nextWeekdayKey(nowDate, targetDay) {
    const currentDay = nowDate.getDay();
    let diff = (targetDay - currentDay + 7) % 7;
    if (diff === 0) diff = 7;
    return addDays(toDateKey(nowDate), diff);
  }

  function normalizeHour(hour, minute, daypartHint, isToday, nowDate) {
    let h = hour;
    const m = Number.isFinite(minute) ? minute : 0;
    if (daypartHint === "evening" && h >= 1 && h <= 11) {
      h += 12;
    } else if (daypartHint === "afternoon" && h >= 1 && h <= 7) {
      h += 12;
    } else if (daypartHint === "morning" && h === 12) {
      h = 0;
    } else if (!daypartHint && h >= 1 && h <= 11) {
      if (isToday && nowDate instanceof Date) {
        const nowMins = nowDate.getHours() * 60 + nowDate.getMinutes();
        const amMins = h * 60 + m;
        const pmMins = (h + 12) * 60 + m;
        if (amMins <= nowMins && pmMins > nowMins) {
          h += 12;
        } else if (h >= 1 && h <= 6) {
          h += 12;
        }
      } else if (h >= 1 && h <= 6) {
        // Pragmatic daytime heuristic for spoken Dutch ("morgen om 4 uur" -> 16:00)
        h += 12;
      }
    }
    return h;
  }

  function parseDutchInput(raw, nowDate) {
    const now = nowDate instanceof Date ? nowDate : new Date();
    const todayKey = toDateKey(now);
    const cleaned = String(raw || "").trim();
    if (!cleaned) return [];

    // Split multi-task sentences cleanly
    const segments = cleaned
      .split(
        /(?:,|;|\ben\s+(?=(?:om|over|vandaag|morgen|overmorgen|maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag|elke\s+dag|dagelijks|straks|vanavond|rond)\b)|\ben\s+nog\b|\bdaarna\b)/i
      )
      .map((s) => s.trim())
      .filter(Boolean);

    const results = [];

    for (const seg of segments) {
      let text = seg;
      let date = todayKey;
      let time = "";
      let repeatDaily = false;
      let daypartHint = "";

      // Recurring daily check
      const dailyRe = /\b(?:elke\s+dag|dagelijks|iedere\s+dag|elke\s+ochtend)\b/i;
      if (dailyRe.test(text)) {
        repeatDaily = true;
        if (/elke\s+ochtend/i.test(text)) daypartHint = "morning";
        text = text.replace(dailyRe, " ");
      }

      // Daypart hints
      if (/\b(?:'s\s*avonds|vanavond)\b/i.test(text)) {
        daypartHint = "evening";
        text = text.replace(/\b(?:'s\s*avonds|vanavond)\b/i, " ");
      } else if (/\b(?:'s\s*middags|vanmiddag|namiddag)\b/i.test(text)) {
        daypartHint = "afternoon";
        text = text.replace(/\b(?:'s\s*middags|vanmiddag|namiddag)\b/i, " ");
      } else if (/\b(?:'s\s*ochtends|vanochtend|'s\s*morgens|vanmorgen)\b/i.test(text)) {
        daypartHint = "morning";
        text = text.replace(/\b(?:'s\s*ochtends|vanochtend|'s\s*morgens|vanmorgen)\b/i, " ");
      }

      // Date keywords
      if (/\bovermorgen\b/i.test(text)) {
        date = addDays(todayKey, 2);
        text = text.replace(/\bovermorgen\b/i, " ");
      } else if (/\bmorgen\b/i.test(text)) {
        date = addDays(todayKey, 1);
        text = text.replace(/\bmorgen\b/i, " ");
      } else if (/\bvandaag\s+nog\b|\bvandaag\b/i.test(text)) {
        date = todayKey;
        text = text.replace(/\bvandaag\s+nog\b|\bvandaag\b/i, " ");
      } else {
        const wdMatch = text.match(
          /\b(?:op\s+|aanstaande\s+)?(maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|zondag)\b/i
        );
        if (wdMatch) {
          const dayNum = WEEKDAYS[wdMatch[1].toLowerCase()];
          date = nextWeekdayKey(now, dayNum);
          text = text.replace(wdMatch[0], " ");
        }
      }

      const isToday = date === todayKey && !repeatDaily;

      // Strip "straks" filler (implies later today)
      if (/\bstraks\b/i.test(text)) {
        text = text.replace(/\bstraks\b/i, " ");
      }

      // Time expressions
      const relMin = text.match(/\bover\s+(\d+)\s*(?:minuten|minuut|min)\b/i);
      const relHr = text.match(/\bover\s+(\d+)\s*(?:uur|u)\b/i);
      const kwartOver = text.match(/\b(?:om|rond)?\s*kwart\s+over\s+(\d{1,2})(?:\s*uur)?\b/i);
      const kwartVoor = text.match(/\b(?:om|rond)?\s*kwart\s+voor\s+(\d{1,2})(?:\s*uur)?\b/i);
      const halfMatch = text.match(/\b(?:om|rond)?\s*half\s+(\d{1,2})(?:\s*uur)?\b/i);
      const exactMatch = text.match(/\b(?:om|rond)?\s*(\d{1,2})\s*(?:u|:|\s*uur)\s*(\d{2})?(?:\s*uur)?\b/i);

      if (relMin) {
        const target = addMinutesToDate(now, parseInt(relMin[1], 10));
        date = target.date;
        time = target.time;
        text = text.replace(relMin[0], " ");
      } else if (relHr) {
        const target = addMinutesToDate(now, parseInt(relHr[1], 10) * 60);
        date = target.date;
        time = target.time;
        text = text.replace(relHr[0], " ");
      } else if (kwartOver) {
        const h = normalizeHour(parseInt(kwartOver[1], 10), 15, daypartHint, isToday, now);
        if (h >= 0 && h <= 23) {
          time = `${pad2(h)}:15`;
          text = text.replace(kwartOver[0], " ");
        }
      } else if (kwartVoor) {
        let h = parseInt(kwartVoor[1], 10) - 1;
        if (h < 0) h = 23;
        h = normalizeHour(h, 45, daypartHint, isToday, now);
        if (h >= 0 && h <= 23) {
          time = `${pad2(h)}:45`;
          text = text.replace(kwartVoor[0], " ");
        }
      } else if (halfMatch) {
        let h = parseInt(halfMatch[1], 10) - 1;
        if (h < 0) h = 23;
        h = normalizeHour(h, 30, daypartHint, isToday, now);
        if (h >= 0 && h <= 23) {
          time = `${pad2(h)}:30`;
          text = text.replace(halfMatch[0], " ");
        }
      } else if (exactMatch) {
        const rawH = parseInt(exactMatch[1], 10);
        const m = exactMatch[2] ? parseInt(exactMatch[2], 10) : 0;
        const h = normalizeHour(rawH, m, daypartHint, isToday, now);
        if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
          time = `${pad2(h)}:${pad2(m)}`;
          text = text.replace(exactMatch[0], " ");
        }
      }

      // Clean filler words
      text = text
        .replace(/^(?:en|ook|nog|straks|moet\s+ik|ik\s+moet)\s+/i, "")
        .replace(/\s+/g, " ")
        .replace(/^[.,\-:\s]+|[.,\-:\s]+$/g, "")
        .trim();

      if (!text) continue;
      const title = text.charAt(0).toUpperCase() + text.slice(1);
      results.push({ title, date, time, repeatDaily });
    }

    return results;
  }

  function escapeIcsText(str) {
    return String(str || "")
      .replace(/\\/g, "\\\\")
      .replace(/;/g, "\\;")
      .replace(/,/g, "\\,")
      .replace(/\r?\n/g, "\\n");
  }

  function buildIcsContent(tasks) {
    const events = [];
    for (const t of tasks) {
      if (!t || !t.time || !t.date) continue;
      const dateCompact = t.date.replace(/-/g, "");
      const [hh, mm] = t.time.split(":");
      const endHHMM = addMinutesToTime(t.time, 30).replace(":", "");
      const reminder = Number.isFinite(Number(t.reminder)) ? Number(t.reminder) : 10;

      const lines = [
        "BEGIN:VEVENT",
        `UID:dagstem-${t.id}-${dateCompact}@local`,
        `DTSTART:${dateCompact}T${hh}${mm}00`,
        `DTEND:${dateCompact}T${endHHMM}00`,
        `SUMMARY:${escapeIcsText(t.title)}`,
      ];
      if (t.repeatDaily) {
        lines.push("RRULE:FREQ=DAILY");
      }
      lines.push(
        "BEGIN:VALARM",
        `TRIGGER:-PT${reminder}M`,
        "ACTION:DISPLAY",
        `DESCRIPTION:Herinnering: ${escapeIcsText(t.title)}`,
        "END:VALARM",
        "END:VEVENT"
      );
      events.push(lines.join("\r\n"));
    }

    return [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//DagStem//Offline iPhone PWA//NL",
      "CALSCALE:GREGORIAN",
      ...events,
      "END:VCALENDAR",
      "",
    ].join("\r\n");
  }

  function parseSyncPayload(raw) {
    const text = String(raw || "").trim();
    if (!text) return [];
    const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const events = [];

    for (const line of lines) {
      const parts = line.split("|").map((p) => p.trim());
      let date = "";
      let time = "";
      let title = "";

      if (parts.length >= 3) {
        // Format: YYYY-MM-DD|HH:mm|Title  (or YYYY-MM-DD||All-day Title)
        date = parts[0];
        time = parts[1];
        title = parts.slice(2).join(" | ").trim();
      } else if (parts.length === 2) {
        // Format: ISO-date|Title  (e.g. 2026-12-21T09:30:00+01:00|Afspraak)
        const iso = parts[0];
        title = parts[1];
        const isoMatch = iso.match(/^(\d{4}-\d{2}-\d{2})(?:[T\s](\d{2}:\d{2}))?/);
        if (isoMatch) {
          date = isoMatch[1];
          time = isoMatch[2] || "";
        }
      }

      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title) continue;
      if (time && !/^\d{2}:\d{2}$/.test(time)) {
        const tm = time.match(/(\d{1,2}):(\d{2})/);
        time = tm ? `${pad2(parseInt(tm[1], 10))}:${tm[2]}` : "";
      }
      // Treat 00:00 all-day fallback cleanly if needed, otherwise keep exact HH:mm
      const syncKey = `cal|${date}|${time}|${title.toLowerCase()}`;
      events.push({ date, time, title, syncKey, source: "calendar" });
    }
    return events;
  }

  function parseIcsContent(icsText) {
    const unfolded = String(icsText || "").replace(/\r?\n[ \t]/g, "");
    const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
    const events = [];

    for (const block of blocks) {
      const body = block.split(/END:VEVENT/i)[0] || "";
      const summaryMatch = body.match(/^SUMMARY(?:;[^:]*)?:(.+)$/im);
      const dtStartMatch = body.match(/^DTSTART(?:;[^:]*)?:(\d{8})(?:T(\d{2})(\d{2})\d{2}(Z)?)?/im);
      if (!summaryMatch || !dtStartMatch) continue;

      const title = summaryMatch[1]
        .replace(/\\n/g, " ")
        .replace(/\\([,;\\])/g, "$1")
        .trim();
      const rawDate = dtStartMatch[1];
      let date = `${rawDate.slice(0, 4)}-${rawDate.slice(4, 6)}-${rawDate.slice(6, 8)}`;
      let time = "";

      if (dtStartMatch[2] && dtStartMatch[3]) {
        if (dtStartMatch[4] === "Z") {
          const utcDate = new Date(
            Date.UTC(
              parseInt(rawDate.slice(0, 4), 10),
              parseInt(rawDate.slice(4, 6), 10) - 1,
              parseInt(rawDate.slice(6, 8), 10),
              parseInt(dtStartMatch[2], 10),
              parseInt(dtStartMatch[3], 10)
            )
          );
          date = toDateKey(utcDate);
          time = `${pad2(utcDate.getHours())}:${pad2(utcDate.getMinutes())}`;
        } else {
          time = `${dtStartMatch[2]}:${dtStartMatch[3]}`;
        }
      }

      if (!title) continue;
      const syncKey = `cal|${date}|${time}|${title.toLowerCase()}`;
      events.push({ date, time, title, syncKey, source: "calendar" });
    }
    return events;
  }

  return {
    pad2,
    toDateKey,
    parseDateKey,
    addDays,
    addMinutesToTime,
    parseDutchInput,
    buildIcsContent,
    parseSyncPayload,
    parseIcsContent,
  };
});

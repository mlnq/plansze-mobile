import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// wstawia film na bieżącą planszę o danym szablonie (okienko 0)
const placeOn = (page, id, tpl = "full") => page.evaluate((id, tpl) => {
  S.boards[S.sel] = newBoard(tpl);
  setPhoto(cur(), 0, id);
  renderAll();
}, id, tpl);
// zapisuje blob wyniku eksportu na dysk i zwraca ffprobe jako obiekt
async function probeResult(page, i) {
  const b64 = await page.evaluate(async (i) => {
    const blob = lastResults[i].blob;
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.readAsDataURL(blob); });
  }, i);
  const file = path.join(mkdtempSync(path.join(tmpdir(), "plansze-")), "out");
  writeFileSync(file, Buffer.from(b64, "base64"));
  return JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-show_format", "-of", "json", file]).toString());
}
const near = (v, lo, hi, what) => assert.ok(v >= lo && v <= hi, `${what} = ${v}, oczekiwano ${lo}…${hi}`);

export default {
  // ---------------------------------------------------------------- Task 1: import
  async import_video(page, { importFixture }) {
    const id = await importFixture(page);
    assert.ok(id, "import nie zwrócił id");
    const r = await page.evaluate(async (id) => {
      renderLibrary();
      const rec = await blobGet(id);
      return { kind: S.kinds && S.kinds[id], size: S.sizes[id], dur: rec && rec.dur, vdur: S.vdur && S.vdur[id], thumb: thumbImg.has(id) };
    }, id);
    assert.equal(r.kind, "video");
    assert.deepEqual(r.size, [640, 360]);
    near(r.dur, 3.9, 4.1, "rec.dur");
    near(r.vdur, 3.9, 4.1, "S.vdur");
    assert.ok(r.thumb, "brak miniatury");
    await page.evaluate(() => openLibrary());
    const badge = await page.$eval(".lib .vbadge", (e) => e.textContent);
    assert.match(badge, /0:04/);
  },

  async import_bad_video(page) {
    const t0 = Date.now();
    const ids = await page.evaluate(() => importFiles([new File([new Uint8Array(100)], "x.mp4", { type: "video/mp4" })]));
    assert.deepEqual(ids, []);
    assert.ok(Date.now() - t0 < 20000, "import zbyt długi");
    const busyOn = await page.$eval("#busy", (e) => getComputedStyle(e).display !== "none" && e.classList.contains("on"));
    assert.equal(busyOn, false, "#busy nadal widoczny");
  },

  async video_survives_reload(page, { importFixture }) {
    const id = await importFixture(page);
    await page.evaluate(() => saveNow());
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => typeof PROJ !== "undefined" && PROJ.cur && S.library.length);
    const r = await page.evaluate((id) => ({ has: S.library.includes(id), kind: S.kinds[id] }), id);
    assert.ok(r.has, "film zniknął z biblioteki");
    assert.equal(r.kind, "video");
  },

  // ---------------------------------------------------------------- Task 2: podgląd
  async preview_plays(page, { importFixture }) {
    const id = await importFixture(page);
    await placeOn(page, id);
    await wait(1500);
    assert.equal(await page.evaluate((id) => { const v = videoEl(id); return !!v && v.paused; }, id), false, "film nie gra");
    const a = await page.evaluate(() => cv.toDataURL());
    await wait(500);
    const b = await page.evaluate(() => cv.toDataURL());
    assert.notEqual(a, b, "podgląd się nie zmienia");
  },

  async preview_loops_in_trim(page, { importFixture }) {
    const id = await importFixture(page);
    await placeOn(page, id);
    await page.evaluate((id) => { cur().trim = { [id]: { a: 1, b: 1.5 } }; renderAll(); }, id);
    await wait(800);
    for (let i = 0; i < 20; i++) {
      const t = await page.evaluate((id) => videoEl(id).currentTime, id);
      near(t, 0.9, 1.6, "currentTime");
      await wait(100);
    }
  },

  async preview_stops_other_board(page, { importFixture }) {
    const id = await importFixture(page);
    await placeOn(page, id);
    await wait(1000);
    await page.evaluate(() => { S.boards.push(newBoard("blank")); selectBoard(S.boards.length - 1); });
    await wait(300);
    assert.equal(await page.evaluate((id) => videoEl(id).paused, id), true, "film gra na innej planszy");
  },

  // ---------------------------------------------------------------- Task 3: przycinanie i długość
  async duration_rules(page, { importFixture }) {
    const id = await importFixture(page);
    await placeOn(page, id);
    const r = await page.evaluate((id) => {
      const b = cur(), out = {};
      out.auto = boardDuration(b);
      b.trim = { [id]: { a: 0, b: 0.3 } }; out.short = boardDuration(b);
      b.dur = 90; out.over = boardDuration(b);
      b.dur = 10; out.fixed = boardDuration(b);
      out.none = boardDuration(newBoard("grid4"));
      out.keys = "trim" in newBoard("full") && "dur" in newBoard("full") && SPREAD_KEYS.includes("trim") && SPREAD_KEYS.includes("dur");
      return out;
    }, id);
    near(r.auto, 3.9, 4.1, "auto");
    assert.equal(r.short, 1);
    assert.equal(r.over, 60);
    assert.equal(r.fixed, 10);
    assert.equal(r.none, 0);
    assert.ok(r.keys, "newBoard/SPREAD_KEYS bez trim/dur");
  },

  async trim_follows_swap(page, { importFixture }) {
    const vid = await importFixture(page);
    const ph = await importFixture(page, "photo.jpg");
    const t = await page.evaluate((vid, ph) => {
      S.boards[S.sel] = newBoard("grid4");
      const b = cur();
      setPhoto(b, 0, vid); setPhoto(b, 1, ph);
      b.trim = { [vid]: { a: 1, b: 2 } };
      const sl = safeSlots(b);
      swapSlots(sl.find((x) => x.pi === 0), sl.find((x) => x.pi === 1));
      return { t: trimOf(b, vid), at1: b.photos[1] === vid };
    }, vid, ph);
    assert.ok(t.at1, "zamiana nie przeniosła filmu");
    assert.deepEqual(t.t, { a: 1, b: 2 });
  },

  async trim_ui(page, { importFixture }) {
    const vid = await importFixture(page);
    const ph = await importFixture(page, "photo.jpg");
    await page.evaluate((vid, ph) => {
      S.boards[S.sel] = newBoard("split50");
      setPhoto(cur(), 0, vid); setPhoto(cur(), 1, ph);
      ui.selKey = safeSlots(cur()).find((x) => x.path === ph).key; renderAll();
    }, vid, ph);
    const barPhoto = await page.$eval("#bar", (e) => e.textContent);
    assert.ok(!barPhoto.includes("Przytnij"), "Przytnij przy zdjęciu");
    await page.evaluate((vid) => { ui.selKey = safeSlots(cur()).find((x) => x.path === vid).key; renderAll(); }, vid);
    const clicked = await page.evaluate(() => {
      const btn = [...document.querySelectorAll("#bar button")].find((b) => b.textContent.includes("✂ Przytnij"));
      if (!btn) return false;
      btn.click(); return true;
    });
    assert.ok(clicked, "brak przycisku ✂ Przytnij");
    assert.equal(await page.$eval("#sheetTitle", (e) => e.textContent), "Przytnij film");
    assert.equal(await page.$$eval("#sheetBody input[type=range]", (l) => l.length), 2);
  },

  async duration_ui(page, { importFixture }) {
    const vid = await importFixture(page);
    await page.evaluate(() => { S.boards[S.sel] = newBoard("grid4"); renderAll(); openSheet("board", "Plansza", []); renderBoardSheet(); });
    assert.ok(!(await page.$eval("#sheetBody", (e) => e.textContent)).includes("Długość filmu"), "sekcja przy planszy bez filmu");
    await page.evaluate((vid) => { setPhoto(cur(), 0, vid); renderAll(); }, vid);
    const r = await page.evaluate(() => {
      const t = $("#sheetBody").textContent;
      const range = [...document.querySelectorAll("#sheetBody input[type=range]")].find((i) => i.max === "60");
      return { sec: t.includes("Długość filmu"), auto: t.includes("Auto"), min: range && range.min };
    });
    assert.ok(r.sec, "brak sekcji Długość filmu");
    assert.ok(r.auto, "brak przełącznika Auto");
    assert.equal(r.min, "1");
  },

  // ---------------------------------------------------------------- Task 4: eksport MP4
  async export_mp4(page, { importFixture }) {
    const vid = await importFixture(page);
    const ph = await importFixture(page, "photo.jpg");
    const names = await page.evaluate(async (vid, ph) => {
      S.boards[S.sel] = newBoard("split50");
      const b = cur();
      setPhoto(b, 0, vid); setPhoto(b, 1, ph);
      b.trim = { [vid]: { a: 0.5, b: 2 } }; b.dur = 3;
      exportWhich = "cur";
      await runExport();
      return lastResults.map((r) => r.name);
    }, vid, ph);
    assert.equal(names.length, 1);
    assert.match(names[0], /\.mp4$/);
    const pr = await probeResult(page, 0);
    const v = pr.streams.find((x) => x.codec_type === "video");
    assert.ok(v, "brak strumienia wideo");
    assert.equal(v.width, 1080);
    assert.equal(v.height, 1440);
    assert.ok(!pr.streams.some((x) => x.codec_type === "audio"), "jest dźwięk");
    near(+pr.format.duration, 2.5, 3.5, "długość");
    assert.ok(await page.$eval(".results video", (e) => !!e), "brak podglądu <video> w wynikach");
  },

  async export_mixed(page, { importFixture }) {
    const vid = await importFixture(page);
    const ph = await importFixture(page, "photo.jpg");
    const names = await page.evaluate(async (vid, ph) => {
      const a = newBoard("full"); setPhoto(a, 0, vid); a.dur = 1;
      const b = newBoard("full"); setPhoto(b, 0, ph);
      S.boards = [a, b]; S.sel = 0;
      exportWhich = "all";
      await runExport();
      return lastResults.map((r) => r.name);
    }, vid, ph);
    assert.equal(names.length, 2);
    assert.match(names[0], /\.mp4$/);
    assert.match(names[1], /\.jpg$/);
  },

  async export_no_recorder(page, { importFixture }) {
    const vid = await importFixture(page);
    const ph = await importFixture(page, "photo.jpg");
    const r = await page.evaluate(async (vid, ph) => {
      window.MediaRecorder = undefined;
      const a = newBoard("full"); setPhoto(a, 0, vid);
      const b = newBoard("full"); setPhoto(b, 0, ph);
      S.boards = [a, b]; S.sel = 0;
      exportWhich = "all";
      await runExport();
      return { names: lastResults.map((x) => x.name), toast: $("#toast").textContent };
    }, vid, ph);
    assert.deepEqual(r.names.map((n) => n.split(".").pop()), ["jpg"]);
    assert.match(r.toast, /nie umie zapisać filmu/);
  },

  // ---------------------------------------------------------------- poprawki po przeglądzie
  async old_spread_project_editable(page, { importFixture }) {
    const ph = await importFixture(page, "photo.jpg");
    const r = await page.evaluate((ph) => {
      // plansze zapisane przed wersją z filmami: bez trim/dur
      const mk = (i) => { const b = newBoard("pano"); delete b.trim; delete b.dur; b.photos = [ph]; b.spread = { id: "s1", i, n: 2 }; return b; };
      S.boards = [mk(0), mk(1)]; S.sel = 0;
      const st = JSON.parse(snap());
      return loadProject(PROJ.cur).then(() => {
        try { change(() => { cur().gap = 33; }); return { ok: true, other: S.boards[1].gap }; }
        catch (e) { return { ok: false, err: e.message }; }
      });
    }, ph);
    assert.ok(r.ok, "edycja rzuca: " + r.err);
    assert.equal(r.other, 33, "druga część panoramy nie zsynchronizowana");
  },

  async export_not_allowed_message(page, { importFixture }) {
    const vid = await importFixture(page);
    const t = await page.evaluate(async (vid) => {
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 1;
      S.boards = [b]; S.sel = 0; renderAll();
      HTMLMediaElement.prototype.play = function () { return Promise.reject(new DOMException("The request is not allowed by the user agent", "NotAllowedError")); };
      exportWhich = "all";
      await runExport();
      return $("#toast").textContent;
    }, vid);
    assert.match(t, /niskiego zużycia energii/);
    assert.ok(!/not allowed/i.test(t), "angielski komunikat w toaście");
  },

  async export_aborts_when_hidden(page, { importFixture }) {
    const vid = await importFixture(page);
    const r = await page.evaluate(async (vid) => {
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 4;
      S.boards = [b]; S.sel = 0;
      exportWhich = "all";
      lastResults = [];
      const p = runExport();
      await new Promise((res) => setTimeout(res, 1200));
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
      await p;
      return { n: lastResults.length, toast: $("#toast").textContent };
    }, vid);
    assert.equal(r.n, 0, "zapisano niepełny film");
    assert.match(r.toast, /przerwany/);
  },

  async preview_paused_during_export(page, { importFixture }) {
    const vid = await importFixture(page);
    await placeOn(page, vid);
    await wait(1000);
    const paused = await page.evaluate(async (vid) => {
      cur().dur = 2;
      exportWhich = "cur";
      const p = runExport();
      await new Promise((res) => setTimeout(res, 1000));
      const during = videoEl(vid).paused;
      await p;
      return during;
    }, vid);
    assert.equal(paused, true, "podgląd gra w trakcie eksportu");
  },

  async export_video_ready_frame(page, { importFixture }) {
    const vid = await importFixture(page);
    const r = await page.evaluate(async (vid) => {
      const v = await exportVideo(vid, 1);
      return { rs: v.readyState, t: v.currentTime };
    }, vid);
    assert.ok(r.rs >= 2, "brak klatki po przewinięciu: readyState " + r.rs);
    near(r.t, 0.95, 1.05, "currentTime");
  },

  // ---------------------------------------------------------------- drobne poprawki
  async export_draw_throttled(page, { importFixture }) {
    const vid = await importFixture(page);
    const n = await page.evaluate(async (vid) => {
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 2;
      S.boards = [b]; S.sel = 0; renderAll();
      let calls = 0;
      const orig = drawBoard;
      drawBoard = function (...a) { if (a[0].canvas.width === 1080) calls++; return orig.apply(this, a); };
      exportWhich = "all";
      await runExport();
      drawBoard = orig;
      return calls;
    }, vid);
    near(n, 40, 75, "klatki rysowane w 2 s");
  },

  async export_empty_recording_fails(page, { importFixture }) {
    const vid = await importFixture(page);
    const r = await page.evaluate(async (vid) => {
      window.MediaRecorder = class {
        static isTypeSupported() { return true; }
        start() {}
        stop() { setTimeout(() => this.onstop && this.onstop(), 0); }
      };
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 1;
      S.boards = [b]; S.sel = 0;
      exportWhich = "all"; lastResults = [];
      await runExport();
      return { n: lastResults.length, toast: $("#toast").textContent };
    }, vid);
    assert.equal(r.n, 0, "pusty film pokazany jako gotowy");
    assert.match(r.toast, /Nie udało się zapisać filmu/);
  },

  async export_webm_warns(page, { importFixture }) {
    const vid = await importFixture(page);
    const r = await page.evaluate(async (vid) => {
      const orig = MediaRecorder.isTypeSupported;
      MediaRecorder.isTypeSupported = (t) => t.startsWith("video/webm") && orig.call(MediaRecorder, t);
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 1;
      S.boards = [b]; S.sel = 0;
      exportWhich = "all";
      await runExport();
      return { names: lastResults.map((x) => x.name), toast: $("#toast").textContent };
    }, vid);
    assert.match(r.names[0], /\.webm$/);
    assert.match(r.toast, /WebM/);
  },

  async reset_session_drops_videos(page, { importFixture }) {
    const vid = await importFixture(page);
    await placeOn(page, vid);
    await wait(800);
    const n = await page.evaluate(() => { resetSession(); return vidCache.size; });
    assert.equal(n, 0);
  },

  async trim_slider_shows_clamped(page, { importFixture }) {
    const vid = await importFixture(page);
    await placeOn(page, vid);
    const r = await page.evaluate((vid) => {
      cur().trim = { [vid]: { a: 0, b: 2 } };
      openTrim(vid);
      const row = [...document.querySelectorAll("#sheetBody .row")].find((x) => x.textContent.startsWith("Od"));
      const inp = row.querySelector("input");
      inp.value = "3.5";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      return { shown: row.querySelector(".v").textContent, a: trimOf(cur(), vid).a };
    }, vid);
    assert.equal(r.a, 1.7);
    assert.equal(r.shown, "1.7");
  },

  async auto_off_rounds_up(page, { importFixture }) {
    const vid = await importFixture(page);
    await placeOn(page, vid);
    const d = await page.evaluate((vid) => {
      cur().trim = { [vid]: { a: 0, b: 2.4 } };
      openSheet("board", "Plansza", []); renderBoardSheet();
      const row = [...document.querySelectorAll("#sheetBody .row")].find((x) => x.textContent.includes("Auto"));
      row.querySelector("button, input, .sw, [role=switch]").click();
      return cur().dur;
    }, vid);
    assert.equal(d, 3);
  },

  async video_wording(page, { importFixture }) {
    const vid = await importFixture(page);
    const r = await page.evaluate(async (vid) => {
      ui.libSel = new Set([vid]);
      const p = removeSelected();
      await new Promise((res) => setTimeout(res, 50));
      const dlg = $("#dlg").textContent;
      [...document.querySelectorAll("#dlg button")].find((b) => b.textContent === "Anuluj").click();
      await p;
      const b = newBoard("full"); setPhoto(b, 0, vid); b.dur = 1;
      S.boards = [b]; S.sel = 0; exportWhich = "all";
      await runExport();
      return { dlg, results: $("#sheetBody").textContent };
    }, vid);
    assert.match(r.dlg, /film/);
    assert.ok(!/zdjęcie zniknie/.test(r.dlg), "dialog mówi o zdjęciu");
    assert.ok(!/przytrzymać palec/.test(r.results), "podpowiedź o przytrzymaniu przy filmie");
  },
};

import assert from "node:assert/strict";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// wstawia film na bieżącą planszę o danym szablonie (okienko 0)
const placeOn = (page, id, tpl = "full") => page.evaluate((id, tpl) => {
  S.boards[S.sel] = newBoard(tpl);
  setPhoto(cur(), 0, id);
  renderAll();
}, id, tpl);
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
};

import assert from "node:assert/strict";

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
};

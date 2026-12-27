# Filmy w kolażach – plan wdrożenia

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Filmy obok zdjęć w każdym układzie planszy, przycinanie, zapętlanie do zadanej długości i eksport planszy z filmem do MP4 bez dźwięku.

**Architecture:** Wszystko w `index.html` (jeden plik, bez builda). Film to zwykły element biblioteki z flagą `S.kinds[id] = "video"`. `drawBoard` dostaje z `getImg` element `<video>` zamiast obrazka, więc geometria układów się nie zmienia. Eksport: płótno w pełnej rozdzielczości, `canvas.captureStream(30)` + `MediaRecorder`, nagrywanie w czasie rzeczywistym.

**Tech Stack:** vanilla JS, Canvas 2D, IndexedDB, MediaRecorder. Testy: `puppeteer-core` + systemowy Chrome, ffmpeg/ffprobe do fixture i sprawdzania wyniku.

**Spec:** `docs/superpowers/specs/2026-12-27-wideo-w-kolazach-design.md`

## Global Constraints

- Jeden plik `index.html`, żadnych nowych zależności w aplikacji; działa offline (PWA, `sw.js`).
- Długość planszy maks. **60 s** (limit Instagrama na slajd karuzeli), min. **1 s**.
- Bez dźwięku w eksporcie.
- Typy nagrywania w kolejności: `video/mp4;codecs=avc1.640028`, `video/mp4;codecs=avc1`, `video/mp4`, `video/webm;codecs=vp9`, `video/webm`; bitrate `8_000_000`, `captureStream(30)`.
- Plansza bez filmu eksportuje się jak dotąd (JPG/PNG).
- Teksty UI po polsku, w stylu istniejących (`h(...)`, `toast`, `openSheet`, `sliderRow`, `switchRow`).
- **Odchylenie od specu (decyzja budującego):** przycięcie trzymane per plansza per film: `board.trim[id]`, a nie per indeks okienka. Przeżywa zamianę/przesuwanie okienek, a w układzie „Rozmyte tło” tło i przód z tego samego filmu są zsynchronizowane.

## Review Focus

1. MOV z iPhone'a (HEVC) w Chrome na Androidzie/desktopie może się nie zdekodować → import ma pominąć plik z komunikatem, a nie zawiesić się na „Wczytywanie…” (timeout 15 s na `loadedmetadata`/klatkę). Test w Task 1.
2. Film usunięty z pamięci przeglądarki po restarcie → `restorePhotos` traktuje go jak zgubione zdjęcie (miniatura = plakat, więc działa bez zmian). Test w Task 1 (przeładowanie strony).
3. Zamiana okienek / „Podmień” na film z innym przycięciem → przycięcie idzie za filmem (klucz = id). Test w Task 3.
4. Długość „Auto” przy przycięciu 0,3 s → co najmniej 1 s; zadana długość > 60 → 60. Test w Task 3.
5. Przeglądarka bez `MediaRecorder`/`captureStream` → eksport planszy z filmem kończy się czytelnym `toast`, plansze ze zdjęciami eksportują się dalej. Test w Task 4.

---

### Task 1: Import filmów + środowisko testowe

**Files:**
- Create: `tests/package.json` (`"type": "module"`, devDependency `puppeteer-core@23.11.1`), `tests/run.mjs`, `tests/fixtures/clip.mp4`, `.gitignore` (`tests/node_modules/`)
- Modify: `index.html` – `importFiles` (~l. 873), `renderLibrary` (~l. 1650), `onFiles`, `DEFAULT_STATE` (~l. 655), CSS

**Interfaces:**
- Produces: `S.kinds: {[id]: "video"}` (brak klucza = zdjęcie); `S.vdur: {[id]: number}` (długość filmu w s); `isVideo(id) -> boolean`; rekord blob filmu `{ orig: File, mid: Blob(jpg 1400), thumb: Blob(jpg 320), w, h, video: true, dur: number }`; `videoPoster(file) -> Promise<{ el: HTMLVideoElement, w, h, dur }>` (klatka z `min(0.5, dur/2)`).
- Test harness: `tests/run.mjs` uruchamia `python3 -m http.server 8765` w katalogu repo, Chrome headless, wystawia helper `importFixture(page) -> id` (fetch `tests/fixtures/clip.mp4` → `File` → `importFiles([f])`). Każdy test to funkcja `async (page) => {...}` z `assert` z `node:assert/strict`; `node tests/run.mjs [nazwa]` uruchamia wszystkie lub jeden.

- [ ] **Step 1:** Fixture: `ffmpeg -f lavfi -i testsrc=size=640x360:rate=30 -t 4 -pix_fmt yuv420p -c:v libx264 tests/fixtures/clip.mp4`; `cd tests && npm i`.
- [ ] **Step 2: Testy (failing)**
  - `import_video`: po `importFixture` → `S.kinds[id] === "video"`, `S.sizes[id]` = `[640, 360]`, `(await blobGet(id)).dur` i `S.vdur[id]` w `[3.9, 4.1]`, `thumbImg.has(id)`, kafelek w bibliotece ma element `.vbadge` z tekstem `0:04`.
  - `import_bad_video`: `importFiles([new File([new Uint8Array(100)], "x.mp4", {type: "video/mp4"})])` zwraca `[]` w < 20 s, `#busy` niewidoczny.
  - `video_survives_reload`: po imporcie i `saveNow()` przeładowanie strony → `S.library` zawiera id, `S.kinds[id] === "video"`.
- [ ] **Step 3: Uruchom** `node tests/run.mjs` → FAIL (`S.kinds` undefined).
- [ ] **Step 4: Implementacja.** Filtr w `importFiles` przepuszcza `video/*` i `.mp4|.mov|.m4v|.webm`; dla filmu `videoPoster` (z timeoutem 15 s → wyjątek → `bad++`) zamiast `loadImg`, `mid`/`thumb` przez istniejące `scaled()` (dodaj obsługę `videoWidth` w `dims()`). `DEFAULT_STATE` dostaje `kinds: {}, vdur: {}`. `accept` inputu: `"image/*,video/*,.heic,.heif,.hif,.mov"`. Znaczek `.vbadge` (▶ + `m:ss`) na kafelku. Teksty: „Wczytywanie zdjęć i filmów…”, `Dodano N plików` gdy były filmy.
- [ ] **Step 5: Uruchom** → PASS.
- [ ] **Step 6: Commit** `feat: import filmów do biblioteki`.

### Task 2: Odtwarzanie filmów w podglądzie

**Files:**
- Modify: `index.html` – sekcja „obrazy” (~l. 754), `previewImg`, `drawPreview` (~l. 1116), `renderStripNow`

**Interfaces:**
- Consumes: `isVideo(id)`, rekord blob z Task 1; `trimOf(board, id)` z Task 3 — w tym tasku tymczasowo `{a: 0, b: S.vdur[id]}` + `board.trim?.[id]` przez tę samą nazwę funkcji (Task 3 ją rozbuduje).
- Produces: `videoEl(id) -> HTMLVideoElement | null` (cache `vidCache: Map`, `muted`, `playsInline`, `preload="auto"`, src = objectURL `rec.orig`; zwraca element dopiero gdy `readyState >= 2`); `syncPreviewVideos()` – gra filmy z bieżącej planszy, pauzuje resztę; pętla `requestAnimationFrame` działa tylko gdy bieżąca plansza ma film i karta jest widoczna (`document.hidden` → stop).

- [ ] **Step 1: Testy (failing)**
  - `preview_plays`: film na planszy `full` → po 1,5 s `videoEl(id).paused === false`; dwa zrzuty `cv` (`toDataURL`) w odstępie 500 ms są różne.
  - `preview_loops_in_trim`: `cur().trim = {[id]: {a: 1, b: 1.5}}` → przez 2 s próbkowane `currentTime` zawsze w `[0.9, 1.6]`.
  - `preview_stops_other_board`: przejście na planszę bez filmu → `videoEl(id).paused === true`.
- [ ] **Step 2: Uruchom** → FAIL.
- [ ] **Step 3: Implementacja.** `previewImg(id, px)` dla filmu zwraca `videoEl(id) || thumbImg.get(id)`. W pętli rAF: dla każdego grającego filmu, gdy `currentTime >= b - 0.03` albo `< a` → `currentTime = a`; potem `drawPreview()`. `renderAll`/`selectBoard`/`loadProject` wołają `syncPreviewVideos()`. Oś plansz (`renderStripNow`) zostaje na plakatach. Znaczek ▶ w rogu okienka z filmem tylko w dużym podglądzie (wzór: znaczek zoomu w `drawBoard`).
- [ ] **Step 4: Uruchom** → PASS.
- [ ] **Step 5: Commit** `feat: filmy grają w podglądzie planszy`.

### Task 3: Przycinanie i długość planszy

**Files:**
- Modify: `index.html` – `newBoard` (~l. 490), `SPREAD_KEYS` (~l. 701), `renderBar` (~l. 1520), `renderBoardSheet` (~l. 1746), nowa funkcja `openTrim`

**Interfaces:**
- Consumes: `videoEl`, `isVideo`, rekord `dur`.
- Produces:
  - `newBoard` dodaje `trim: {}`, `dur: null`; `SPREAD_KEYS` += `"trim", "dur"`.
  - `trimOf(board, id) -> {a: number, b: number}` – `board.trim[id]` albo domyślnie `{a: 0, b: S.vdur[id]}`.
  - `boardVideos(board) -> string[]` – unikalne id filmów w `safeSlots(board)`.
  - `boardDuration(board) -> number | 0` – 0 gdy brak filmów; inaczej `clamp(board.dur ?? max(b - a), 1, 60)`.
  - `openTrim(id)` – arkusz „Przytnij film”: `<video>` z fragmentem w pętli, `sliderRow` „Od” i „Do” (krok 0.1 s, `b - a >= 0.3`), etykieta długości; zmiany przez `change()`.
- [ ] **Step 1: Testy (failing)**
  - `duration_rules`: plansza z filmem 4 s: `boardDuration` = 4; trim `{a:0, b:0.3}` → 1; `dur = 90` → 60; `dur = 10` → 10; plansza bez filmu → 0.
  - `trim_follows_swap`: grid4, film w okienku 0 z trimem `{a:1,b:2}`, zdjęcie w okienku 1; `swapSlots` → `trimOf(cur(), id)` dalej `{a:1,b:2}`.
  - `trim_ui`: zaznaczenie okienka z filmem (`ui.selKey`, `renderBar()`) → w `#bar` przycisk „✂ Przytnij”; klik → `#sheetTitle` = „Przytnij film”; dla zdjęcia przycisku brak.
  - `duration_ui`: arkusz planszy z filmem ma sekcję „Długość filmu” z przełącznikiem „Auto” i suwakiem 1–60; plansza bez filmu – brak sekcji.
- [ ] **Step 2: Uruchom** → FAIL.
- [ ] **Step 3: Implementacja** wg Interfaces. `removeSelected` (usuwanie z biblioteki) czyści `trim[id]` na planszach i `S.kinds/S.vdur`.
- [ ] **Step 4: Uruchom** → PASS (razem z testami Task 1–2).
- [ ] **Step 5: Commit** `feat: przycinanie filmów i długość planszy`.

### Task 4: Eksport MP4

**Files:**
- Modify: `index.html` – sekcja „eksport” (~l. 1963): `renderFull`, `runExport`, `showResults`, `openExport`

**Interfaces:**
- Consumes: `boardVideos`, `boardDuration`, `trimOf`, `fullImage`, `drawBoard`.
- Produces:
  - `pickVideoMime() -> string | null` – pierwszy typ z Global Constraints, dla którego `MediaRecorder.isTypeSupported`.
  - `recordBoard(board, onProgress: (f: number) => void) -> Promise<Blob>` – świeże elementy `<video>` (nie z podglądu) dla `boardVideos(board)`, czeka na `canplay`, ustawia `currentTime = a`, startuje wszystkie naraz; rysuje co klatkę (rAF) `drawBoard` w pełnej rozdzielczości (zdjęcia przez `fullImage` jak w `renderFull`) + `toGray` gdy `bw`; pętla `b → a`; po `boardDuration(board)` s zatrzymuje recorder. Rzuca `Error("Ta przeglądarka nie umie zapisać filmu.")` gdy brak `pickVideoMime()`.
  - `runExport`: plansza z `boardVideos(b).length` → `recordBoard`, rozszerzenie `.mp4` lub `.webm` wg typu; pasek postępu `Plansza i z N – film 3/12 s`. Błąd jednej planszy nie przerywa pozostałych (zbiera i pokazuje jeden `toast`).
  - `showResults`: dla `blob.type` `video/*` → `<video controls muted playsinline loop>` zamiast `<img>`.
  - `openExport`: podpowiedź „Plansze z filmem zapiszą się jako MP4 – eksport trwa tyle, ile film.” gdy są takie plansze.
- [ ] **Step 1: Testy (failing)**
  - `export_mp4`: plansza `split50` (film z trimem `{a:0.5,b:2}` + zdjęcie), `dur = 3`, `exportWhich="cur"`, `runExport()` → `lastResults[0].name` kończy się `.mp4`; blob zapisany na dysk i `ffprobe` → szerokość 1080, wysokość 1440, długość w `[2.5, 3.5]`, brak strumienia audio.
  - `export_mixed`: dwie plansze (z filmem i bez) → wyniki `.mp4` i `.jpg`.
  - `export_no_recorder`: `window.MediaRecorder = undefined` → `runExport()` daje `.jpg` dla planszy ze zdjęciami i `#toast` zawiera „nie umie zapisać filmu”.
- [ ] **Step 2: Uruchom** → FAIL.
- [ ] **Step 3: Implementacja** wg Interfaces.
- [ ] **Step 4: Uruchom** wszystkie testy → PASS.
- [ ] **Step 5: Commit** `feat: eksport planszy z filmem do MP4`.

### Task 5: Cache PWA i wdrożenie

**Files:**
- Modify: `sw.js` – `CACHE = "plansze-v2"`

- [ ] **Step 1:** Zmień nazwę cache (wymusza świeży `index.html` u zainstalowanych).
- [ ] **Step 2:** `node tests/run.mjs` → wszystko PASS.
- [ ] **Step 3:** Commit `chore: odśwież cache PWA`, `git push`.
- [ ] **Step 4:** Po deployu: `curl -s https://mlnq.github.io/plansze-mobile/sw.js | grep plansze-v2` i test `export_mp4` uruchomiony na adresie produkcyjnym (`BASE=https://mlnq.github.io/plansze-mobile/ node tests/run.mjs export_mp4`) → PASS.

# Filmy w kolażach – eksport MP4

## Po co
Kolaż z filmów i zdjęć na jednej planszy, zapisany jako MP4 do wrzucenia na Instagram (np. jako slajd karuzeli). Dźwięk niepotrzebny. Filmy można przyciąć i zapętlić do zadanej długości.

## Cele
- Import filmów (`video/*`, w tym MOV z iPhone'a) do biblioteki obok zdjęć.
- Film wstawia się w dowolne okienko dowolnego układu – kadrowanie, zoom, przesuwanie, rozmyte tło, czarno-białe działają jak dla zdjęć.
- **Przycięcie** każdego filmu: fragment od–do (osobno dla każdego okienka).
- **Długość planszy**: „Auto” (najdłuższy przycięty fragment) albo zadana liczba sekund. Krótsze fragmenty **zapętlają się** do końca planszy.
- Eksport: plansza z filmem → MP4 (bez dźwięku); plansza bez filmu → JPG/PNG jak dotąd.

## Poza zakresem
- Dźwięk, muzyka, przejścia, napisy, animacje.
- Łączenie kilku plansz w jeden film.

## Ograniczenia
- Jeden plik HTML, bez builda; działa offline (PWA).
- Instagram: maks. 60 s na slajd karuzeli → długość ograniczona do 60 s.
- Pamięć telefonu: oryginalny plik filmu trzymany w IndexedDB (jak oryginały zdjęć).

## Sposoby (rozważone)
- **A) MediaRecorder + `canvas.captureStream()` – wybrany.** Zero zależności, Safari iOS daje MP4 (H.264), Chrome też. Eksport trwa tyle, ile film; na słabym telefonie przy wielu filmach możliwe zgubione klatki.
- B) WebCodecs + `mp4-muxer`, klatka po klatce z przewijaniem. Zawsze płynne, ale więcej kodu, zależność, wolne przewijanie na iOS, iOS 16.4+. Zostaje jako ewentualna późniejsza wymiana samego eksportu.
- C) ffmpeg.wasm – odrzucone (30+ MB, bardzo wolne na telefonie).

## Projekt
- **Dane:** rekord w `blobs` dostaje `video: true`, `dur`; `mid`/`thumb` to klatka-plakat (z ~0,5 s lub `trim.a`). W stanie: `S.kinds[id] = "video"`. Przycięcie w planszy obok kadru: `board.trim[idx] = {a, b}` (sekundy), długość planszy `board.dur` (`null` = Auto).
- **Rysowanie:** `getImg` może zwrócić `<video>`; `dims()` obsługuje `videoWidth/videoHeight`. Bez zmian w geometrii układów.
- **Podgląd:** filmy bieżącej planszy grają wyciszone (`playsinline`, `muted`), w pętli w swoim fragmencie; podgląd odświeża się w `requestAnimationFrame` tylko gdy plansza ma filmy. W bibliotece i na osi znaczek ▶ z czasem trwania.
- **Przycinanie:** stuknięcie okienka z filmem → w menu „Przytnij”: arkusz z podglądem i dwoma suwakami (od/do) + odtwarzanie fragmentu.
- **Długość planszy:** w ustawieniach planszy (gdy ma film): „Auto” / suwak 1–60 s.
- **Eksport MP4:** płótno w pełnej rozdzielczości, `captureStream(30)`, `MediaRecorder` z pierwszym obsługiwanym typem z listy (`video/mp4;codecs=avc1…`, `video/mp4`, `video/webm;codecs=vp9`, `video/webm`), bitrate ~8 Mb/s. Filmy startują od `a`, przy `b` wracają do `a`. Pasek postępu = czas / długość. Zdjęcia w pełnej rozdzielczości jak w eksporcie JPG.
- **Wyniki:** podgląd `<video>` zamiast `<img>`, udostępnianie/zapis jak dotąd.

## Do decyzji budującego
- Dokładne miejsce przycisków w istniejącym UI (zgodnie z obecnym stylem).
- Fallback, gdy przeglądarka nie umie MP4 (WebM + komunikat).

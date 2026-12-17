# MarkPDF+ — 여러 형식 → Markdown 변환기

기존 markpdf(PDF → Markdown)를 확장한 버전입니다. 빌드 과정 없이 `index.html` 한 장과 서버 함수 하나로 동작합니다.

## 지원 형식

| 형식 | 확장자 | 사용 라이브러리 | 비고 |
| --- | --- | --- | --- |
| PDF | pdf | pdf.js 3.11 | 글자 크기 제목 감지, 페이지 구분선, 스캔 페이지 OCR |
| Word | docx | mammoth | 제목·목록·표 보존 (`.doc`는 미지원) |
| PowerPoint | pptx | JSZip (직접 파싱) | 슬라이드 제목, 글머리 수준, 표, 발표자 노트 |
| Excel | xlsx xls xlsm ods | SheetJS | 시트별 표, 숨김 시트 표시 |
| 이미지 | jpg png gif webp heic … | exifr + 캡션 | EXIF·GPS 메타데이터, 설명 생성, 이미지 속 글자 |
| 오디오 | mp3 wav m4a ogg flac … | jsmediatags + Whisper | 태그 메타데이터, 음성 받아쓰기(타임스탬프) |
| HTML | html htm | Turndown | EUC-KR 자동 인식, 머리글 없는 표도 표로 변환 |
| CSV/TSV | csv tsv | Papa Parse | UTF-8 / EUC-KR(CP949) 자동 판별 |
| JSON | json ndjson | 내장 | 공공데이터 OpenAPI 응답의 `items.item` 등을 찾아 표로 |
| XML | xml rss | 내장 | 반복 항목 → 표, resultCode 등 요약 정보 |
| ZIP | zip | JSZip | 안의 파일을 하나씩 변환, 한글 파일명(CP949) 처리 |
| EPUB | epub | JSZip + Turndown | 서지정보 + 본문 순서(spine)대로 |
| YouTube | URL | `api/youtube.js` | 제목·채널·설명 + 자막(30초 단위 문단, 시각 링크) |

## 배포 (Vercel)

1. 이 폴더를 GitHub 저장소에 올립니다 (기존 markpdf 저장소에 덮어써도 됩니다).
2. Vercel에서 Import → Framework Preset: **Other** → Deploy.
3. `index.html`은 정적 페이지로, `api/youtube.js`는 서버리스 함수(`/api/youtube`)로 자동 배포됩니다.

로컬 실행: `npx vercel dev` (YouTube 자막까지 확인) 또는 아무 정적 서버(`npx serve .`)로 열면 YouTube를 제외한 모든 기능이 동작합니다.

## 엔진별 동작 환경

| 기능 | 배포판(Vercel) | claude.ai 아티팩트 |
| --- | --- | --- |
| 텍스트 기반 변환 전부 | 동작 | 동작 |
| OCR | Tesseract.js (kor/eng/jpn) | Claude 비전 |
| 이미지 설명 | 영어 자동 캡션(vit-gpt2) + Tesseract | Claude 비전 (한국어 설명 + 글자 인식) |
| 음성 받아쓰기 | Whisper (transformers.js, 브라우저 실행) | 불가 (모델 다운로드 차단) |
| YouTube 자막 | `api/youtube` | 불가 (링크 정보만) |

Whisper·캡션 모델은 처음 쓸 때 Hugging Face에서 내려받습니다(tiny ≈ 40MB, base ≈ 80MB, small ≈ 250MB). 이후에는 브라우저 캐시를 씁니다.

## 새 형식 추가하는 법

`index.html`의 `<script>` 안에서 `registerConverter`를 하나 더 호출하면 됩니다. 파일 선택 필터와 지원 형식 표시는 자동으로 갱신됩니다.

```js
registerConverter({
  id: 'hwpx', label: '한글(HWPX)', exts: ['hwpx'],
  async convert(file, ctx) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const xml = xmlDoc(await zip.file('Contents/section0.xml').async('string'));
    const paras = all(xml, 'p').map(p => all(p, 't').map(t => t.textContent).join('')).filter(Boolean);
    return { markdown: `# ${baseName(file.name)}\n\n` + paras.join('\n\n') };
  }
});
```

`ctx`에서 쓸 수 있는 것:

- `ctx.opts` — 화면의 변환 옵션 값 (`maxRows`, `ocr`, `langs` 등)
- `ctx.progress('메시지')` — 진행 상황 표시
- `ctx.note('메시지')` — 결과 위에 노란 알림으로 표시
- `ctx.convertChild(file)` — 다른 변환기로 하위 파일 변환 (ZIP처럼 묶음 형식용)

공용 도우미: `loadScript(url)`, `decodeText(buf)`(UTF-8/EUC-KR 자동), `toMdTable(rows)`, `kvTable(pairs)`, `getTurndown()`(HTML→MD), `xmlDoc/first/all/kids`(XML 탐색), `claudeImage(blob, prompt)`, `tesseractOCR(canvas, langs)`, `getPipeline(task, model)`(transformers.js).

## 주의

- YouTube 자막은 비공식 방식이라 YouTube 정책 변경이나 Vercel 서버 IP 차단으로 실패할 수 있습니다. 실패하면 영상 정보만 넣고 알림을 띄웁니다.
- 큰 표는 '표 최대 행 수'(기본 5,000행)에서 자릅니다. 0으로 두면 전부 넣습니다.
- 파일은 서버로 업로드되지 않습니다. YouTube 함수만 영상 ID를 서버로 보냅니다.

/*!
 * ══════════════════════════════════════════════════════════════════════════
 *  collab-router 실시간 열차 도착 클라이언트 — 무의존성 UMD (ES5 문법)
 * ══════════════════════════════════════════════════════════════════════════
 *  · 런던(london)  : TfL Unified API 를 브라우저에서 "직접" 호출 (키·Worker 불필요)
 *  · 베를린(berlin): v6.bvg.transport.rest 를 브라우저에서 "직접" 호출 (키·Worker 불필요)
 *  · 독일(germany): Transitous(MOTIS) API 를 브라우저에서 "직접" 호출 (DB/ICE 전국, 키 불필요)
 *  · 서울(seoul)  : WORKER_BASE_URL 설정 시 Worker(/seoul/subway|bus) 호출,
 *                   미설정 시 { ok:false, reason:"worker_not_configured" } 반환 (가짜 데이터 금지)
 *  · 뉴욕(nyc)    : WORKER_BASE_URL 설정 시 Worker(/nyc/subway) 호출,
 *                   미설정 시 { ok:false, reason:"worker_not_configured" }
 *  · 일본(tokyo/osaka/...): 실시간 도착 API 를 가장하지 않고
 *                   { ok:false, reason:"official_link_recommended", links:[...] } 반환
 *
 *  표준 반환 도착 항목:
 *    { line, direction, destination, minutes, status, badge:"live", platform, expectedAt, ... }
 *
 *  사용법:
 *    <script>window.REALTIME_API_BASE = ""; // (선택) https://<worker>.workers.dev</script>
 *    <script src="realtime-client.js"></script>
 *    <script>
 *      CollabRealtime.fetchArrivals({ city: "london", stationName: "Waterloo" })
 *        .then(function (res) { console.log(res.arrivals); });
 *    </script>
 *
 *  · 8초 타임아웃 · 메모리 20초 캐시 · 에러 시 오래된 캐시로 폴백(fallback:true)
 * ══════════════════════════════════════════════════════════════════════════
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(root);
  } else {
    root.CollabRealtime = factory(root);
  }
})(typeof globalThis !== "undefined" ? globalThis : (typeof window !== "undefined" ? window : this), function (root) {
  "use strict";

  var VERSION = "1.0.0";
  var DEFAULT_TIMEOUT_MS = 8000;
  var DEFAULT_CACHE_TTL_MS = 20000;
  var MAX_STALE_MS = 10 * 60 * 1000; // 에러 폴백으로 재사용할 오래된 캐시 최대 나이
  var DEFAULT_LIMIT = 12;

  var TFL_BASE = "https://api.tfl.gov.uk";
  var BVG_BASE = "https://v6.bvg.transport.rest";
  var TRANSITOUS_BASE = "https://api.transitous.org/api/v1";

  var config = {
    workerBaseUrl: null, // null 이면 root.REALTIME_API_BASE / root.WORKER_BASE_URL 를 읽는다
    timeoutMs: DEFAULT_TIMEOUT_MS,
    cacheTtlMs: DEFAULT_CACHE_TTL_MS,
    limit: DEFAULT_LIMIT
  };

  var memCache = {}; // key -> { data, expiresAt }

  /* ══════════════════════════════════════════════════════════════════════
   *  대표 역 ID 매핑 테이블 (실측 검증 완료)
   * ══════════════════════════════════════════════════════════════════════ */

  /* ── 런던 TfL NaPTAN ID ─────────────────────────────────────────────────── */
  var LONDON_STATIONS = {
  "Waterloo": {
    "id": "940GZZLUWLO",
    "aliases": [
      "워털루"
    ]
  },
  "Bank": {
    "id": "940GZZLUBNK",
    "alt": [
      "940GZZDLBNK"
    ],
    "aliases": [
      "뱅크"
    ]
  },
  "King's Cross St. Pancras": {
    "id": "940GZZLUKSX",
    "aliases": [
      "킹스크로스",
      "King's Cross St Pancras",
      "King's Cross & St Pancras",
      "St Pancras",
      "킹스크로스",
      "킹스크로스 세인트 판크라스"
    ]
  },
  "Heathrow Terminals 2 & 3": {
    "id": "940GZZLUHRC",
    "alt": [
      "910GHTRWAPT"
    ],
    "aliases": [
      "Heathrow T2 & T3",
      "Heathrow Terminal 2",
      "Heathrow Terminal 3",
      "히스로 2·3 터미널",
      "히스로 공항 2·3터미널"
    ]
  },
  "Heathrow Terminal 5": {
    "id": "940GZZLUHR5",
    "alt": [
      "910GHTRWTM5"
    ],
    "aliases": [
      "Heathrow T5",
      "히스로 5 터미널",
      "히스로 공항 5터미널"
    ]
  },
  "Heathrow Terminal 4": {
    "id": "940GZZLUHR4",
    "aliases": [
      "Heathrow T4",
      "히스로 4 터미널"
    ]
  },
  "London City Airport": {
    "id": "940GZZDLLCA"
  },
  "Paddington": {
    "id": "940GZZLUPAC",
    "alt": [
      "910GPADTLL",
      "910GPADTON",
      "940GZZLUPAH"
    ],
    "aliases": [
      "패딩턴"
    ]
  },
  "Victoria": {
    "id": "940GZZLUVIC",
    "aliases": [
      "빅토리아"
    ]
  },
  "Liverpool Street": {
    "id": "940GZZLULVT",
    "alt": [
      "910GLIVST",
      "910GLIVSTLL"
    ],
    "aliases": [
      "리버풀 스트리트"
    ]
  },
  "London Bridge": {
    "id": "940GZZLULNB",
    "aliases": [
      "런던 브리지"
    ]
  },
  "Euston": {
    "id": "940GZZLUEUS",
    "alt": [
      "910GEUSTON"
    ],
    "aliases": [
      "유스턴"
    ]
  },
  "Charing Cross": {
    "id": "940GZZLUCHX",
    "aliases": [
      "채링 크로스"
    ]
  },
  "Canary Wharf": {
    "id": "940GZZLUCYF",
    "alt": [
      "910GCANWHRF",
      "940GZZDLCAN"
    ],
    "aliases": [
      "카나리워프"
    ]
  },
  "Stratford": {
    "id": "940GZZLUSTD",
    "alt": [
      "910GSTFD",
      "940GZZDLSTD"
    ],
    "aliases": [
      "스트랫퍼드"
    ]
  },
  "Westminster": {
    "id": "940GZZLUWSM",
    "aliases": [
      "웨스트민스터"
    ]
  },
  "Green Park": {
    "id": "940GZZLUGPK",
    "aliases": [
      "그린 파크"
    ]
  },
  "Oxford Circus": {
    "id": "940GZZLUOXC",
    "aliases": [
      "옥스퍼드 서커스"
    ]
  },
  "Tottenham Court Road": {
    "id": "940GZZLUTCR",
    "alt": [
      "910GTOTCTRD"
    ],
    "aliases": [
      "토트넘 코트 로드"
    ]
  },
  "Holborn": {
    "id": "940GZZLUHBN",
    "aliases": [
      "홀본"
    ]
  },
  "South Kensington": {
    "id": "940GZZLUSKS",
    "aliases": [
      "사우스 켄싱턴"
    ]
  },
  "Earl's Court": {
    "id": "940GZZLUECT",
    "aliases": [
      "얼스 코트"
    ]
  },
  "Camden Town": {
    "id": "940GZZLUCTN"
  },
  "Brixton": {
    "id": "940GZZLUBXN"
  },
  "Hammersmith": {
    "id": "940GZZLUHSD"
  },
  "Embankment": {
    "id": "940GZZLUEMB",
    "aliases": [
      "임뱅크먼트"
    ]
  },
  "Piccadilly Circus": {
    "id": "940GZZLUPCC",
    "aliases": [
      "피카딜리 서커스"
    ]
  },
  "Leicester Square": {
    "id": "940GZZLULSQ",
    "aliases": [
      "레스터 스퀘어"
    ]
  },
  "Covent Garden": {
    "id": "940GZZLUCGN"
  },
  "Baker Street": {
    "id": "940GZZLUBST",
    "aliases": [
      "베이커 스트리트"
    ]
  },
  "Notting Hill Gate": {
    "id": "940GZZLUNHG",
    "aliases": [
      "노팅힐 게이트"
    ]
  },
  "Monument": {
    "id": "940GZZLUMMT"
  },
  "Tower Hill": {
    "id": "940GZZLUTWH"
  },
  "Bond Street": {
    "id": "940GZZLUBND",
    "alt": [
      "910GBONDST"
    ],
    "aliases": [
      "본드 스트리트"
    ]
  },
  "Farringdon": {
    "id": "940GZZLUFCN",
    "alt": [
      "910GFRNDXR"
    ],
    "aliases": [
      "패링던"
    ]
  },
  "Moorgate": {
    "id": "940GZZLUMGT"
  },
  "Old Street": {
    "id": "940GZZLUODS"
  },
  "Highbury & Islington": {
    "id": "940GZZLUHAI"
  },
  "Finsbury Park": {
    "id": "940GZZLUFPK"
  },
  "Whitechapel": {
    "id": "940GZZLUWPL",
    "alt": [
      "910GWCHAPEL",
      "910GWCHAPXR"
    ],
    "aliases": [
      "화이트채플"
    ]
  },
  "Custom House": {
    "id": "940GZZDLCUS",
    "alt": [
      "910GCUSTMHS"
    ],
    "aliases": [
      "커스텀하우스"
    ]
  },
  "Shadwell": {
    "id": "940GZZDLSHA",
    "alt": [
      "910GSHADWEL"
    ],
    "aliases": [
      "섀드웰"
    ]
  },
  "Clapham Junction": {
    "id": "910GCLPHMJC",
    "aliases": [
      "클래펌정션"
    ]
  },
  "Greenwich": {
    "id": "940GZZDLGRE",
    "aliases": [
      "그리니치"
    ]
  },
  "Woolwich": {
    "id": "940GZZDLWLA",
    "aliases": [
      "울리치"
    ]
  }
};

  /* ── 베를린 BVG stop ID ────────────────────────────────────────────────── */
  var BERLIN_STATIONS = {
  "Alexanderplatz": {
    "id": "900100003",
    "aliases": [
      "알렉산더플라츠",
      "Alexanderplatz Bhf"
    ]
  },
  "Friedrichstraße": {
    "id": "900100001",
    "aliases": [
      "프리드리히슈트라세",
      "프리드리히스트라세",
      "Friedrichstr."
    ]
  },
  "Hauptbahnhof": {
    "id": "900003201",
    "aliases": [
      "베를린 중앙역",
      "중앙역",
      "Berlin Hbf",
      "Berlin Hauptbahnhof"
    ]
  },
  "Kottbusser Tor": {
    "id": "900013102",
    "aliases": [
      "코트부서 토어"
    ]
  },
  "Nollendorfplatz": {
    "id": "900056102",
    "aliases": [
      "놀렌도르프플라츠"
    ]
  },
  "Hermannplatz": {
    "id": "900078101",
    "aliases": [
      "헤르만플라츠"
    ]
  },
  "Warschauer Straße": {
    "id": "900120004",
    "aliases": [
      "바르샤우어 슈트라세",
      "Warschauer Str."
    ]
  },
  "Stadtmitte": {
    "id": "900100011",
    "aliases": [
      "슈타트미테"
    ]
  },
  "Bismarckstraße": {
    "id": "900024201",
    "aliases": [
      "비스마르크슈트라세",
      "Bismarckstr."
    ]
  },
  "Zoologischer Garten": {
    "id": "900023201",
    "aliases": [
      "동물원역",
      "조올로기셔 가르텐",
      "Zoo"
    ]
  },
  "Wittenbergplatz": {
    "id": "900056101",
    "aliases": [
      "비텐베르크플라츠"
    ]
  },
  "Mehringdamm": {
    "id": "900017101",
    "aliases": [
      "메링담"
    ]
  },
  "Hallesches Tor": {
    "id": "900012103",
    "aliases": [
      "할레셰스 토어"
    ]
  },
  "Leopoldplatz": {
    "id": "900009102",
    "aliases": [
      "레오폴트플라츠"
    ]
  },
  "Potsdamer Platz": {
    "id": "900100020",
    "aliases": [
      "포츠담 광장",
      "포츠다머 플라츠"
    ]
  },
  "Südkreuz": {
    "id": "900058101",
    "aliases": [
      "쥐트크로이츠",
      "베를린 쥐트크로이츠"
    ]
  },
  "Ostbahnhof": {
    "id": "900120005",
    "aliases": [
      "베를린 동역",
      "오스트반호프"
    ]
  },
  "Gesundbrunnen": {
    "id": "900007102",
    "aliases": [
      "게준트브루넨"
    ]
  },
  "Flughafen BER": {
    "id": "900260009",
    "aliases": [
      "베를린 브란덴부르크 공항",
      "BER 공항",
      "Berlin Brandenburg Airport",
      "BER"
    ]
  },
  "Alexanderplatz/Dircksenstr.": {
    "id": "900100024",
    "aliases": [
      "알렉산더플라츠 딕스센슈트라세"
    ]
  }
};

  /* ── 독일 전국(DB/ICE) Transitous stop ID + 좌표(center 폴백용) ────────── */
  var GERMANY_STATIONS = {
  "Frankfurt Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:06412:10:16:16",
    "lat": 50.10629,
    "lon": 8.66196,
    "aliases": [
      "프랑크푸르트 중앙역",
      "프랑크푸르트역",
      "프랑크푸르트 Hbf",
      "Frankfurt (Main) Hauptbahnhof",
      "Frankfurt am Main Hbf"
    ]
  },
  "Frankfurt Airport (Fernbahnhof)": {
    "id": "de-DELFI_de:06412:11511",
    "lat": 50.05316,
    "lon": 8.57019,
    "aliases": [
      "프랑크푸르트 공항 장거리역",
      "Frankfurt Airport Long Distance",
      "Frankfurt Flughafen Fernbahnhof"
    ]
  },
  "Frankfurt Airport (Regionalbahnhof)": {
    "id": "de-DELFI_de:06412:2930",
    "lat": 50.05122,
    "lon": 8.57125,
    "aliases": [
      "Flughafen Frankfurt",
      "Frankfurt (Main) Flughafen",
      "프랑크푸르트 공항",
      "Frankfurt Airport Regional"
    ]
  },
  "Berlin Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:11000:900003200:1:51",
    "lat": 52.52498,
    "lon": 13.36911,
    "aliases": [
      "베를린 중앙역",
      "베를린 Hbf",
      "Berlin Hauptbahnhof"
    ]
  },
  "Berlin Südkreuz": {
    "id": "at-Railway-Current-Reference-Data-2026_Pde:11000:900058101",
    "lat": 52.47505,
    "lon": 13.36531,
    "aliases": [
      "베를린 쥐트크로이츠"
    ]
  },
  "Berlin Ostbahnhof": {
    "id": "at-Railway-Current-Reference-Data-2027_de:11000:900120005:4:55",
    "lat": 52.51058,
    "lon": 13.43517,
    "aliases": [
      "베를린 동역"
    ]
  },
  "Berlin Spandau": {
    "id": "at-Railway-Current-Reference-Data-2026_de:11000:900029101:2:52",
    "lat": 52.53462,
    "lon": 13.19754,
    "aliases": [
      "베를린 슈판다우"
    ]
  },
  "Flughafen BER": {
    "id": "at-Railway-Current-Reference-Data-2027_de:12061:900260009:2:53",
    "lat": 52.36463,
    "lon": 13.51098,
    "aliases": [
      "BER 공항",
      "베를린 브란덴부르크 공항"
    ]
  },
  "München Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:09162:100:11:11",
    "lat": 48.13988,
    "lon": 11.55749,
    "aliases": [
      "뮌헨 중앙역",
      "뮌헨 Hbf",
      "Munich Hbf",
      "München Hauptbahnhof"
    ]
  },
  "Flughafen München": {
    "id": "de-DELFI_de:09178:3240:21",
    "lat": 48.35373,
    "lon": 11.78597,
    "aliases": [
      "뮌헨 공항",
      "Munich Airport",
      "München Flughafen"
    ]
  },
  "Hamburg Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:02000:10950:3:254905",
    "lat": 53.55238,
    "lon": 10.00749,
    "aliases": [
      "함부르크 중앙역",
      "함부르크 Hbf",
      "Hamburg Hauptbahnhof"
    ]
  },
  "Hamburg Airport": {
    "id": "de-DELFI_de:02000:99651",
    "lat": 53.63235,
    "lon": 10.00665,
    "aliases": [
      "함부르크 공항",
      "Hamburg Flughafen"
    ]
  },
  "Köln Hbf": {
    "id": "at-Railway-Current-Reference-Data-2027_de:05315:11201:7:72",
    "lat": 50.94313,
    "lon": 6.95809,
    "aliases": [
      "쾰른 중앙역",
      "쾰른 Hbf",
      "Cologne Hbf",
      "Koeln Hbf"
    ]
  },
  "Köln Messe/Deutz": {
    "id": "at-Railway-Current-Reference-Data-2026_de:05315:11901:7:81",
    "lat": 50.94157,
    "lon": 6.97386,
    "aliases": [
      "쾰른 메세/도이츠"
    ]
  },
  "Stuttgart Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:08111:6115:1:1",
    "lat": 48.78475,
    "lon": 9.18322,
    "aliases": [
      "슈투트가르트 중앙역",
      "슈투트가르트 Hbf"
    ]
  },
  "Stuttgart Flughafen/Messe": {
    "id": "de-DELFI_de:08116:2103",
    "lat": 48.69075,
    "lon": 9.19341,
    "aliases": [
      "슈투트가르트 공항",
      "Stuttgart Airport"
    ]
  },
  "Düsseldorf Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:05111:18235:93:16",
    "lat": 51.2196,
    "lon": 6.79487,
    "aliases": [
      "뒤셀도르프 중앙역",
      "뒤셀도르프 Hbf",
      "Dusseldorf Hbf"
    ]
  },
  "Düsseldorf Flughafen": {
    "id": "de-DELFI_de:05111:18488_G",
    "lat": 51.29201,
    "lon": 6.78684,
    "aliases": [
      "뒤셀도르프 공항",
      "Dusseldorf Airport"
    ]
  },
  "Hannover Hbf": {
    "id": "at-Railway-Current-Reference-Data-2027_de:03241:31:92:3",
    "lat": 52.37697,
    "lon": 9.74103,
    "aliases": [
      "하노버 중앙역",
      "하노버 Hbf",
      "Hanover Hbf"
    ]
  },
  "Hannover Flughafen": {
    "id": "de-DELFI_de:03241:4111",
    "lat": 52.45873,
    "lon": 9.6991,
    "aliases": [
      "하노버 공항",
      "Langenhagen Flughafen"
    ]
  },
  "Nürnberg Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:09564:510:1",
    "lat": 49.44582,
    "lon": 11.08214,
    "aliases": [
      "뉘른베르크 중앙역",
      "뉘른베르크 Hbf",
      "Nuremberg Hbf"
    ]
  },
  "Nürnberg Flughafen": {
    "id": "de-DELFI_de:09564:1391:3:6",
    "lat": 49.49386,
    "lon": 11.07893,
    "aliases": [
      "뉘른베르크 공항",
      "Nuremberg Airport"
    ]
  },
  "Leipzig Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:14713:8010205:4:13",
    "lat": 51.3458,
    "lon": 12.38218,
    "aliases": [
      "라이프치히 중앙역"
    ]
  },
  "Dresden Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:14612:28:10:Gleis3",
    "lat": 51.04002,
    "lon": 13.73153,
    "aliases": [
      "드레스덴 중앙역"
    ]
  },
  "Bremen Hbf": {
    "id": "de-DELFI_de:04011:13927",
    "lat": 53.08348,
    "lon": 8.81383,
    "aliases": [
      "브레멘 중앙역"
    ]
  },
  "Dortmund Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:05913:131:91:16",
    "lat": 51.51789,
    "lon": 7.45872,
    "aliases": [
      "도르트문트 중앙역"
    ]
  },
  "Essen Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:05113:9289:90:1",
    "lat": 51.45174,
    "lon": 7.01394,
    "aliases": [
      "에센 중앙역"
    ]
  },
  "Bonn Hbf": {
    "id": "at-Railway-Current-Reference-Data-2027_de:05314:61101:7:71",
    "lat": 50.73196,
    "lon": 7.09736,
    "aliases": [
      "본 중앙역"
    ]
  },
  "Mannheim Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:08222:2417:4:2",
    "lat": 49.47941,
    "lon": 8.46965,
    "aliases": [
      "만하임 중앙역"
    ]
  },
  "Karlsruhe Hbf": {
    "id": "de-DELFI_de:08212:90_G",
    "lat": 48.99352,
    "lon": 8.40218,
    "aliases": [
      "카를스루에 중앙역"
    ]
  },
  "Freiburg (Breisgau) Hbf": {
    "id": "de-DELFI_de:08311:6508:3:1",
    "lat": 47.99682,
    "lon": 7.8414,
    "aliases": [
      "프라이부르크 중앙역"
    ]
  },
  "Würzburg Hbf": {
    "id": "at-Railway-Current-Reference-Data-2027_de:09663:177:2:2",
    "lat": 49.80189,
    "lon": 9.9359,
    "aliases": [
      "뷔르츠부르크 중앙역"
    ]
  },
  "Heidelberg Hbf": {
    "id": "at-Railway-Current-Reference-Data-2026_de:08221:1160:1:1",
    "lat": 49.40392,
    "lon": 8.67546,
    "aliases": [
      "하이델베르크 중앙역"
    ]
  },
  "Kiel Hbf": {
    "id": "de-DELFI_de:01002:49079",
    "lat": 54.31498,
    "lon": 10.13198,
    "aliases": [
      "킬 중앙역"
    ]
  }
};

  /* ── 뉴욕 MTA GTFS stop ID(복합역=여러 개) + 필요한 피드 ───────────────── */
  var NYC_STATIONS = {
  "Times Sq–42 St": {
    "ids": [
      "127",
      "725",
      "902",
      "R16"
    ],
    "feed": "1234567,nqrw",
    "aliases": [
      "Times Sq-42 St",
      "Times Square–42 St",
      "Times Square-42 St",
      "타임스퀘어",
      "타임스 스퀘어"
    ]
  },
  "Grand Central–42 St": {
    "ids": [
      "631",
      "723",
      "901"
    ],
    "feed": "1234567",
    "aliases": [
      "Grand Central-42 St",
      "Grand Central",
      "그랜드 센트럴",
      "그랜드 센트럴"
    ]
  },
  "34 St–Herald Sq": {
    "ids": [
      "D17",
      "R17"
    ],
    "feed": "bdfm,nqrw",
    "aliases": [
      "34 St-Herald Sq",
      "Herald Square",
      "헤럴드 스퀘어",
      "헤럴드 스퀘어"
    ]
  },
  "14 St–Union Sq": {
    "ids": [
      "L03",
      "R20",
      "635"
    ],
    "feed": "1234567,nqrw,l",
    "aliases": [
      "14 St-Union Sq",
      "Union Square",
      "유니언 스퀘어",
      "유니온 스퀘어"
    ]
  },
  "34 St–Penn Station": {
    "ids": [
      "A28",
      "128"
    ],
    "feed": "1234567,ace",
    "aliases": [
      "34 St-Penn Station",
      "Penn Station",
      "펜 스테이션",
      "펜 스테이션 (8번가)"
    ]
  },
  "59 St–Columbus Circle": {
    "ids": [
      "A24",
      "125"
    ],
    "feed": "1234567,ace,bdfm",
    "aliases": [
      "59 St-Columbus Circle",
      "Columbus Circle",
      "콜럼버스 서클",
      "콜럼버스 서클"
    ]
  },
  "Fulton St": {
    "ids": [
      "A38",
      "G36",
      "M22",
      "229",
      "418"
    ],
    "feed": "1234567,ace,jz,g",
    "aliases": [
      "Fulton Street",
      "풀턴 스트리트",
      "풀턴 스트리트"
    ]
  },
  "Bedford Av": {
    "ids": [
      "L08"
    ],
    "feed": "l",
    "aliases": [
      "Bedford Ave",
      "베드포드 애비뉴",
      "베드포드 애비뉴"
    ]
  },
  "Court Sq": {
    "ids": [
      "F09",
      "G22",
      "719"
    ],
    "feed": "1234567,ace,bdfm,g",
    "aliases": [
      "Court Square",
      "코트 스퀘어",
      "코트 스퀘어"
    ]
  },
  "Atlantic Av–Barclays Ctr": {
    "ids": [
      "R31",
      "D24",
      "235"
    ],
    "feed": "1234567,bdfm,nqrw",
    "aliases": [
      "Atlantic Av-Barclays Ctr",
      "Atlantic Avenue",
      "애틀랜틱 애비뉴",
      "애틀랜틱 애비뉴"
    ]
  },
  "42 St–Bryant Park": {
    "ids": [
      "D16"
    ],
    "feed": "bdfm",
    "aliases": [
      "42 St-Bryant Pk",
      "Bryant Park",
      "브라이언트 파크",
      "브라이언트 파크"
    ]
  },
  "W 4 St–Washington Sq": {
    "ids": [
      "A32",
      "D20"
    ],
    "feed": "ace,bdfm",
    "aliases": [
      "W 4 St-Wash Sq",
      "Washington Square",
      "워싱턴 스퀘어",
      "워싱턴 스퀘어"
    ]
  },
  "14 St (8 Av)": {
    "ids": [
      "L01",
      "A31"
    ],
    "feed": "ace,l",
    "aliases": [
      "14 St-8 Av",
      "8 Av",
      "Eighth Avenue",
      "14가–8번가"
    ]
  },
  "Queensboro Plaza": {
    "ids": [
      "R09",
      "718"
    ],
    "feed": "1234567,nqrw",
    "aliases": [
      "Queensboro Plaza",
      "퀸즈보로 플라자"
    ]
  },
  "Jackson Hts–Roosevelt Av": {
    "ids": [
      "G14",
      "710"
    ],
    "feed": "1234567,ace,bdfm,nqrw",
    "aliases": [
      "Jackson Hts-Roosevelt Av",
      "Jackson Heights",
      "잭슨 하이츠",
      "루스벨트 애비뉴"
    ]
  },
  "Broadway Junction": {
    "ids": [
      "J27",
      "L22",
      "A51"
    ],
    "feed": "1234567,ace,jz,l",
    "aliases": [
      "Broadway Junction",
      "브로드웨이 정션"
    ]
  },
  "Hoyt–Schermerhorn": {
    "ids": [
      "A42"
    ],
    "feed": "ace,g",
    "aliases": [
      "Hoyt-Schermerhorn Sts",
      "Hoyt-Schermerhorn",
      "호이트 스켈머혼"
    ]
  },
  "59 St–Lexington Av": {
    "ids": [
      "R11",
      "629"
    ],
    "feed": "1234567,nqrw",
    "aliases": [
      "Lexington Av/59 St",
      "59 St-Lexington Av",
      "59가–렉싱턴"
    ]
  },
  "Wall St": {
    "ids": [
      "230",
      "419"
    ],
    "feed": "1234567",
    "aliases": [
      "Wall Street",
      "월 스트리트",
      "월 스트리트"
    ]
  },
  "Essex St": {
    "ids": [
      "M18",
      "F15"
    ],
    "feed": "bdfm,jz",
    "aliases": [
      "Delancey St-Essex St",
      "Essex Street",
      "에식스스트리트"
    ]
  },
  "Marcy Av": {
    "ids": [
      "M16"
    ],
    "feed": "jz",
    "aliases": [
      "Marcy Avenue",
      "마시애비뉴"
    ]
  },
  "Jamaica Center": {
    "ids": [
      "G05"
    ],
    "feed": "ace,jz",
    "aliases": [
      "Jamaica Center-Parsons/Archer",
      "Jamaica Center",
      "자메이카센터"
    ]
  },
  "Broad St": {
    "ids": [
      "M23"
    ],
    "feed": "jz",
    "aliases": [
      "Broad Street",
      "브로드스트리트"
    ]
  },
  "Coney Island–Stillwell Av": {
    "ids": [
      "D43"
    ],
    "feed": "bdfm,nqrw",
    "aliases": [
      "Coney Island-Stillwell Av",
      "Coney Island",
      "코니 아일랜드",
      "코니아일랜드"
    ]
  },
  "Jay St–MetroTech": {
    "ids": [
      "A41",
      "R29"
    ],
    "feed": "ace,bdfm,nqrw",
    "aliases": [
      "Jay St-MetroTech",
      "Jay Street",
      "제이스트리트"
    ]
  },
  "Howard Beach–JFK Airport": {
    "ids": [
      "H03"
    ],
    "feed": "ace",
    "aliases": [
      "Howard Beach-JFK Airport",
      "JFK Airport",
      "JFK 공항"
    ]
  },
  "Sutphin Blvd–Archer Av–JFK Airport": {
    "ids": [
      "G06"
    ],
    "feed": "ace,jz",
    "aliases": [
      "Sutphin Blvd-Archer Av-JFK Airport",
      "Sutphin Blvd",
      "JFK Airport"
    ]
  }
};

  /* ── 서울 지하철 역명(서울 열린데이터광장 realtimeStationArrival) ──────── */
  var SEOUL_STATIONS = {
    "서울역": { id: "서울역", aliases: ["Seoul Station", "서울"] },
    "시청": { id: "시청", aliases: ["City Hall"] },
    "광화문": { id: "광화문", aliases: ["Gwanghwamun"] },
    "종각": { id: "종각", aliases: ["Jonggak"] },
    "을지로입구": { id: "을지로입구", aliases: ["Euljiro 1-ga"] },
    "종로3가": { id: "종로3가", aliases: ["Jongno 3-ga"] },
    "동대문": { id: "동대문", aliases: ["Dongdaemun"] },
    "왕십리": { id: "왕십리", aliases: ["Wangsimni"] },
    "성수": { id: "성수", aliases: ["Seongsu"] },
    "건대입구": { id: "건대입구", aliases: ["Konkuk University"] },
    "잠실": { id: "잠실", aliases: ["Jamsil"] },
    "삼성": { id: "삼성", aliases: ["Samseong"] },
    "강남": { id: "강남", aliases: ["Gangnam"] },
    "교대": { id: "교대", aliases: ["Seoul National University of Education"] },
    "고속터미널": { id: "고속터미널", aliases: ["Express Bus Terminal"] },
    "사당": { id: "사당", aliases: ["Sadang"] },
    "신도림": { id: "신도림", aliases: ["Sindorim"] },
    "여의도": { id: "여의도", aliases: ["Yeouido"] },
    "홍대입구": { id: "홍대입구", aliases: ["Hongik University"] },
    "합정": { id: "합정", aliases: ["Hapjeong"] },
    "용산": { id: "용산", aliases: ["Yongsan"] },
    "노량진": { id: "노량진", aliases: ["Noryangjin"] },
    "청량리": { id: "청량리", aliases: ["Cheongnyangni"] },
    "수서": { id: "수서", aliases: ["Suseo"] },
    "판교": { id: "판교", aliases: ["Pangyo"] },
    "디지털미디어시티": { id: "디지털미디어시티", aliases: ["Digital Media City", "DMC"] },
    "김포공항": { id: "김포공항", aliases: ["Gimpo International Airport", "Gimpo Airport"] },
    "인천공항1터미널": { id: "인천공항1터미널", aliases: ["Incheon International Airport Terminal 1", "Incheon Airport T1"] },
    "인천공항2터미널": { id: "인천공항2터미널", aliases: ["Incheon International Airport Terminal 2", "Incheon Airport T2"] }
  };

  /* ── 도시 별칭 → 내부 city 코드 ─────────────────────────────────────────── */
  var CITY_ALIASES = {
    london: "london", uk: "london", "런던": "london", "영국": "london",
    berlin: "berlin", "de-berlin": "berlin", "베를린": "berlin",
    germany: "germany", de: "germany", db: "germany", deutschland: "germany", "독일": "germany",
    seoul: "seoul", kr: "seoul", korea: "seoul", "서울": "seoul", "서울·경기": "seoul",
    nyc: "nyc", newyork: "nyc", "new-york": "nyc", "new_york": "nyc", us: "nyc", "뉴욕": "nyc",
    tokyo: "japan", osaka: "japan", kyoto: "japan", yokohama: "japan", kobe: "japan",
    sendai: "japan", nagoya: "japan", fukuoka: "japan", sapporo: "japan", japan: "japan", jp: "japan",
    "도쿄": "japan", "오사카": "japan", "교토": "japan", "요코하마": "japan", "고베": "japan", "센다이": "japan",
    "일본": "japan"
  };

  var KANSAI_CITIES = { osaka: 1, kyoto: 1, kobe: 1, "오사카": 1, "교토": 1, "고베": 1 };
  var KANTO_CITIES = { tokyo: 1, yokohama: 1, sendai: 1, "도쿄": 1, "요코하마": 1, "센다이": 1 };

  /* ══════════════════════════════════════════════════════════════════════
   *  내부 유틸
   * ══════════════════════════════════════════════════════════════════════ */
  function normKey(s) {
    return String(s == null ? "" : s).toLowerCase()
      .replace(/[\u2018\u2019`]/g, "'")
      .replace(/\u2013|\u2014/g, "-")
      .replace(/\s+/g, " ")
      .trim();
  }

  function buildIndex(table) {
    var idx = {};
    for (var name in table) {
      if (!Object.prototype.hasOwnProperty.call(table, name)) continue;
      var e = table[name];
      idx[normKey(name)] = { name: name, entry: e };
      if (e && e.aliases) {
        for (var i = 0; i < e.aliases.length; i++) {
          var k = normKey(e.aliases[i]);
          if (k && !idx[k]) idx[k] = { name: name, entry: e };
        }
      }
    }
    return idx;
  }

  var INDEX = {
    london: buildIndex(LONDON_STATIONS),
    berlin: buildIndex(BERLIN_STATIONS),
    germany: buildIndex(GERMANY_STATIONS),
    seoul: buildIndex(SEOUL_STATIONS),
    nyc: buildIndex(NYC_STATIONS)
  };

  var TABLE = {
    london: LONDON_STATIONS,
    berlin: BERLIN_STATIONS,
    germany: GERMANY_STATIONS,
    seoul: SEOUL_STATIONS,
    nyc: NYC_STATIONS
  };

  function normalizeCity(city) {
    var k = String(city == null ? "" : city).trim().toLowerCase();
    return CITY_ALIASES[k] || null;
  }

  /** { city, stationName } → 매핑 항목 { name, entry } 또는 null */
  function resolveStation(city, stationName) {
    var c = normalizeCity(city);
    if (!c || c === "japan") return null;
    var idx = INDEX[c];
    if (!idx) return null;
    var k = normKey(stationName);
    if (!k) return null;
    if (idx[k]) return idx[k];
    // "역" 접미사 유연 매칭 (예: "서울" → "서울역")
    if (c === "seoul") {
      if (idx[k + "역"]) return idx[k + "역"];
      if (/역$/.test(k) && idx[k.slice(0, -1)]) return idx[k.slice(0, -1)];
    }
    return null;
  }

  function isAbortError(e) {
    return !!(e && (e.name === "AbortError" || /abort|timeout/i.test(String(e.message || ""))));
  }

  function cleanStationName(s) {
    return String(s == null ? "" : s)
      .replace(/\s*Underground Station\s*$/i, "")
      .replace(/\s*DLR Station\s*$/i, "")
      .replace(/\s*Rail Station\s*$/i, "")
      .replace(/\s*\(Berlin\)\s*$/i, "")
      .trim();
  }

  function getWorkerBase() {
    if (config.workerBaseUrl !== null && config.workerBaseUrl !== undefined) {
      return String(config.workerBaseUrl || "").replace(/\/+$/, "");
    }
    var candidate = "";
    if (root) candidate = root.REALTIME_API_BASE || root.WORKER_BASE_URL || "";
    return String(candidate || "").replace(/\/+$/, "");
  }

  function setWorkerBase(url) {
    config.workerBaseUrl = (url === null || url === undefined) ? null : String(url);
  }

  function configure(o) {
    o = o || {};
    if (Object.prototype.hasOwnProperty.call(o, "workerBaseUrl")) setWorkerBase(o.workerBaseUrl);
    if (o.timeoutMs) config.timeoutMs = Number(o.timeoutMs) || DEFAULT_TIMEOUT_MS;
    if (o.cacheTtlMs) config.cacheTtlMs = Number(o.cacheTtlMs) || DEFAULT_CACHE_TTL_MS;
    if (o.limit) config.limit = Number(o.limit) || DEFAULT_LIMIT;
  }

  function clearCache() { memCache = {}; }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function readCache(key, allowStale) {
    var m = memCache[key];
    if (!m) return null;
    var now = Date.now();
    if (m.expiresAt > now) return m.data;
    // 만료됐어도 에러 폴백용으로 남겨 둔다 (allowStale=true 일 때만 사용)
    if (allowStale) {
      if ((now - m.storedAt) <= MAX_STALE_MS) return m.data;
      delete memCache[key];
    }
    return null;
  }

  function writeCache(key, data) {
    memCache[key] = { data: clone(data), storedAt: Date.now(), expiresAt: Date.now() + config.cacheTtlMs };
  }

  function withMeta(data, meta) {
    var out = clone(data);
    out.cached = !!(meta && meta.cached);
    out.fallback = !!(meta && meta.fallback);
    if (meta && meta.stale) out.stale = true;
    if (meta && meta.fallbackReason) out.fallbackReason = meta.fallbackReason;
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  표준 도착 배열 정규화 (Worker 와 동일 규칙)
   * ══════════════════════════════════════════════════════════════════════ */
  function minutesFromSeconds(sec) {
    var n = Number(sec);
    if (!isFinite(n) || n < 0) return 0;
    return Math.max(0, Math.ceil(n / 60));
  }

  function normalizeTfl(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var p = list[i] || {};
      var secs = Number(p.timeToStation);
      var minutes = isFinite(secs) ? minutesFromSeconds(secs) : 0;
      var line = p.lineName || p.lineId || "";
      var destination = cleanStationName(p.towards || p.destinationName || "");
      var dirRaw = String(p.direction || "").toLowerCase();
      var direction = dirRaw === "inbound" ? "Inbound" : (dirRaw === "outbound" ? "Outbound" : (p.platformName || ""));
      var status = minutes <= 0 ? "Arriving" : (isFinite(secs) && secs <= 60 ? "Due" : "On time");
      out.push({
        line: line, lineId: p.lineId || "", direction: direction, destination: destination,
        minutes: minutes, status: status, badge: "live",
        platform: p.platformName || "", expectedAt: p.expectedArrival || null,
        mode: p.modeName || "tube", vehicleId: p.vehicleId || ""
      });
    }
    out.sort(function (a, b) { return a.minutes - b.minutes; });
    return out;
  }

  function normalizeBvg(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    var nowMs = Date.now();
    for (var i = 0; i < list.length; i++) {
      var d = list[i] || {};
      var whenStr = d.when || d.plannedWhen || null;
      var whenMs = whenStr ? Date.parse(whenStr) : NaN;
      var cancelled = !d.when && !!d.plannedWhen;
      var minutes = isFinite(whenMs) ? Math.max(0, Math.ceil((whenMs - nowMs) / 60000)) : 0;
      var delaySec = (typeof d.delay === "number" && isFinite(d.delay)) ? d.delay : 0;
      var status;
      if (cancelled) status = "Cancelled";
      else if (delaySec >= 60) status = "Delayed +" + Math.round(delaySec / 60) + " min";
      else if (minutes <= 0) status = "Arriving";
      else status = "On time";
      var ln = d.line || {};
      var dest = d.direction || (d.destination && d.destination.name) || "";
      out.push({
        line: ln.name || ln.productName || "", lineId: ln.id || "",
        direction: dest, destination: dest, minutes: minutes, status: status,
        badge: cancelled ? "cancelled" : "live",
        platform: d.platform || d.plannedPlatform || "",
        expectedAt: d.when || d.plannedWhen || null,
        mode: ln.product || ln.productName || "", delaySec: delaySec,
        operator: (ln.operator && ln.operator.name) || ""
      });
    }
    out.sort(function (a, b) { return a.minutes - b.minutes; });
    return out;
  }

  function normalizeTransitous(stopTimes) {
    var out = [];
    if (!Array.isArray(stopTimes)) return out;
    var nowMs = Date.now();
    for (var i = 0; i < stopTimes.length; i++) {
      var s = stopTimes[i] || {};
      var p = s.place || {};
      var depStr = p.departure || p.scheduledDeparture || null;
      if (!depStr) continue;
      var depMs = Date.parse(depStr);
      if (!isFinite(depMs)) continue;
      var schedStr = p.scheduledDeparture || p.scheduledArrival || depStr;
      var schedMs = Date.parse(schedStr);
      var minutes = Math.max(0, Math.ceil((depMs - nowMs) / 60000));
      var delaySec = isFinite(schedMs) ? Math.round((depMs - schedMs) / 1000) : 0;
      var cancelled = !!(s.cancelled || s.tripCancelled || p.cancelled);
      var status;
      if (cancelled) status = "Cancelled";
      else if (delaySec >= 60) status = "Delayed +" + Math.round(delaySec / 60) + " min";
      else if (minutes <= 0) status = "Arriving";
      else status = "On time";
      var line = s.routeShortName || s.displayName || String(s.routeLongName || "").trim() || s.mode || "";
      var dest = s.headsign || (s.tripTo && s.tripTo.name) || "";
      var realTime = s.realTime !== false && p.departureTimestampReason !== "SCHEDULED";
      out.push({
        line: line, lineId: s.routeId || "", direction: dest, destination: dest,
        minutes: minutes, status: status,
        badge: cancelled ? "cancelled" : (realTime ? "live" : "scheduled"),
        platform: p.track || p.platform || "", expectedAt: depStr, scheduledAt: schedStr,
        mode: s.mode || "", delaySec: delaySec, agency: s.agencyName || "", tripId: s.tripId || ""
      });
    }
    out.sort(function (a, b) { return a.minutes - b.minutes; });
    return out;
  }

  var TRANSITOUS_RAIL_MODES = ["HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL", "REGIONAL_RAIL", "SUBURBAN", "METRO", "SUBWAY"];

  /** Worker 가 돌려준 arrivals 를 표준 형태로 보정 */
  function sanitizeArrivals(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    for (var i = 0; i < list.length; i++) {
      var a = list[i] || {};
      var item = {
        line: String(a.line == null ? "" : a.line),
        direction: String(a.direction == null ? "" : a.direction),
        destination: String(a.destination == null ? "" : a.destination),
        minutes: isFinite(Number(a.minutes)) ? Math.max(0, Number(a.minutes)) : 0,
        status: String(a.status == null ? (Number(a.minutes) <= 0 ? "Arriving" : "On time") : a.status),
        badge: a.badge || "live",
        platform: a.platform || "",
        expectedAt: a.expectedAt || null,
        mode: a.mode || ""
      };
      for (var k in a) {
        if (Object.prototype.hasOwnProperty.call(a, k) && !(k in item)) item[k] = a[k];
      }
      out.push(item);
    }
    out.sort(function (x, y) { return x.minutes - y.minutes; });
    return out;
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  타임아웃 fetch (8초)
   * ══════════════════════════════════════════════════════════════════════ */
  var REALTIME_UA = "XCV-collab-router-realtime/1.0 (+https://choxcv-alt.github.io)";

  function fetchJson(url, timeoutMs, extraHeaders) {
    var ms = timeoutMs || config.timeoutMs || DEFAULT_TIMEOUT_MS;
    return new Promise(function (resolve, reject) {
      if (typeof fetch !== "function") {
        var fe = new Error("fetch is not available");
        fe.name = "FetchUnavailable";
        reject(fe);
        return;
      }
      var settled = false;
      var controller = null;
      var headers = { "Accept": "application/json" };
      if (extraHeaders) {
        for (var hk in extraHeaders) {
          if (Object.prototype.hasOwnProperty.call(extraHeaders, hk)) headers[hk] = extraHeaders[hk];
        }
      }
      var opts = { method: "GET", headers: headers, cache: "no-store" };
      if (typeof AbortController !== "undefined") {
        controller = new AbortController();
        opts.signal = controller.signal;
      }
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        try { if (controller) controller.abort(); } catch (e) { /* noop */ }
        var te = new Error("timeout after " + ms + "ms");
        te.name = "AbortError";
        reject(te);
      }, ms);
      fetch(url, opts).then(function (res) {
        return res.text().then(function (text) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          var body = null;
          try { body = text ? JSON.parse(text) : null; } catch (e) { body = null; }
          resolve({ ok: !!res.ok, status: res.status, body: body, text: text });
        });
      }).catch(function (err) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  일본: 가짜 실시간 금지 → 공식 운행정보/Yahoo!乗換案内 링크 반환
   * ══════════════════════════════════════════════════════════════════════ */
  var JP_LINK_DEFS = {
    yahoo: { label: "Yahoo!乗換案内 — 실시간 운행·출발 시각", url: "https://transit.yahoo.co.jp/", kind: "journey" },
    jreast: { label: "JR동일본 運行情報 (간토)", url: "https://traininfo.jreast.co.jp/train_info/kanto.aspx", kind: "status" },
    tokyometro: { label: "도쿄메트로 運行情報", url: "https://www.tokyometro.jp/unkou/index.html", kind: "status" },
    toei: { label: "도에이교통 運行情報", url: "https://www.kotsu.metro.tokyo.jp/unkou/", kind: "status" },
    jrwest: { label: "JR서일본 運行情報", url: "https://trafficinfo.westjr.co.jp/", kind: "status" },
    osakametro: { label: "Osaka Metro 運行情報", url: "https://subway.osakametro.co.jp/guide/subway_information.php", kind: "status" },
    odpt: { label: "ODPT (도쿄 오픈데이터 센터) — 무료 회원가입·이용 신청", url: "https://developer.odpt.org/", kind: "api" }
  };

  function japanFallback(cityRaw, stationName) {
    var c = String(cityRaw || "").trim().toLowerCase();
    var order;
    if (KANSAI_CITIES[c]) {
      order = ["yahoo", "jrwest", "osakametro", "jreast", "tokyometro", "toei", "odpt"];
    } else if (KANTO_CITIES[c]) {
      order = ["yahoo", "jreast", "tokyometro", "toei", "jrwest", "osakametro", "odpt"];
    } else {
      order = ["yahoo", "jreast", "tokyometro", "toei", "jrwest", "osakametro", "odpt"];
    }
    var links = [];
    for (var i = 0; i < order.length; i++) links.push(clone(JP_LINK_DEFS[order[i]]));
    links.push({
      label: "Google 지도에서 역·열차 확인",
      url: "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(((stationName ? stationName + " " : "") + "station Japan").trim()),
      kind: "map"
    });
    return {
      ok: false,
      city: cityRaw,
      station: stationName || "",
      reason: "official_link_recommended",
      badge: "official_links_only",
      message: "일본(JR·도쿄메트로 등)은 공개 실시간 도착 API가 제한적이라 가짜 실시간 데이터를 만들지 않습니다. 공식 운행정보·Yahoo!乗換案内 바로가기를 이용하세요. (ODPT는 무료 가입·신청 후 Worker 의 /jp/odpt 엔드포인트로 일부 데이터 연동 가능)",
      links: links,
      fallback: false,
      cached: false
    };
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  도시별 실제 요청
   * ══════════════════════════════════════════════════════════════════════ */
  function unknownStation(city, stationName, cityLabel) {
    return {
      ok: false, city: city, station: stationName || "", reason: "unknown_station",
      message: (cityLabel || city) + " 대표 역 목록에 없는 역입니다. stopId 를 직접 넘기거나 대표 역 이름을 사용하세요.",
      fallback: false, cached: false
    };
  }

  function workerNotConfigured(city, station, missingInfo) {
    return {
      ok: false, city: city, station: station || "", reason: "worker_not_configured",
      message: missingInfo || "이 도시의 실시간 도착은 무료 Cloudflare Worker(중계 서버)와 API 키가 필요합니다. window.REALTIME_API_BASE 에 Worker URL 을 설정하세요. (apps/collab-realtime-worker/README_KO.md)",
      fallback: false, cached: false
    };
  }

  function performFetch(job) {
    var city = job.city;
    var station = job.station;
    var mode = job.mode || "subway";

    /* ── 런던: 브라우저에서 TfL 직접 호출 ── */
    if (city === "london") {
      var londonStop = job.stopId || (job.resolved && job.resolved.id);
      if (!londonStop) return Promise.resolve(unknownStation("london", station, "런던"));
      var tflUrl = TFL_BASE + "/StopPoint/" + encodeURIComponent(londonStop) + "/Arrivals";
      return fetchJson(tflUrl).then(function (res) {
        if (!res.ok || !Array.isArray(res.body)) {
          return { ok: false, city: "london", station: station, stopId: londonStop, reason: res.status === 404 ? "station_not_found" : "http_error", status: res.status, message: "TfL API 응답 오류 (" + res.status + ")", fallback: false, cached: false };
        }
        var arrivals = normalizeTfl(res.body).slice(0, config.limit);
        return {
          ok: true, city: "london", station: station, stopId: londonStop,
          arrivals: arrivals, count: arrivals.length, source: "tfl-unified-api",
          badge: "live", fetchedAt: new Date().toISOString()
        };
      });
    }

    /* ── 베를린: 브라우저에서 BVG 직접 호출 ── */
    if (city === "berlin") {
      var bvgStop = job.stopId || (job.resolved && job.resolved.id);
      if (!bvgStop) return Promise.resolve(unknownStation("berlin", station, "베를린"));
      var bvgUrl = BVG_BASE + "/stops/" + encodeURIComponent(bvgStop) + "/departures?duration=60&results=" + config.limit;
      return fetchJson(bvgUrl).then(function (res) {
        if (!res.ok || !res.body) {
          return { ok: false, city: "berlin", station: station, stopId: bvgStop, reason: res.status === 404 ? "station_not_found" : "http_error", status: res.status, message: "BVG API 응답 오류 (" + res.status + ")", fallback: false, cached: false };
        }
        var list = Array.isArray(res.body.departures) ? res.body.departures : [];
        var arrivals = normalizeBvg(list).slice(0, config.limit);
        return {
          ok: true, city: "berlin", station: station, stopId: bvgStop,
          arrivals: arrivals, count: arrivals.length, source: "bvg.transport.rest",
          badge: "live", fetchedAt: new Date().toISOString()
        };
      });
    }

    /* ── 독일 전국(DB/ICE): 브라우저에서 Transitous 직접 호출 ── */
    if (city === "germany") {
      var deStop = job.stopId || (job.resolved && job.resolved.id);
      var deLat = job.resolved && job.resolved.lat;
      var deLon = job.resolved && job.resolved.lon;
      var deCenter = job.center || (deLat != null && deLon != null ? (deLat + "," + deLon) : "");
      if (!deStop && !deCenter) return Promise.resolve(unknownStation("germany", station, "독일"));
      var trParams = [];
      if (deStop) trParams.push("stopId=" + encodeURIComponent(deStop));
      if (deCenter) {
        trParams.push("center=" + encodeURIComponent(deCenter));
        trParams.push("radius=120");
        trParams.push("exactRadius=false");
      }
      trParams.push("n=48");
      trParams.push("arriveBy=false");
      trParams.push("direction=LATER");
      var trUrl = TRANSITOUS_BASE + "/stoptimes?" + trParams.join("&");
      // Transitous 는 식별 가능한 User-Agent 를 요구합니다(브라우저에서는 브라우저 UA 가 자동 사용됨).
      return fetchJson(trUrl, null, { "User-Agent": REALTIME_UA }).then(function (res) {
        if (!res.ok || !res.body) {
          return { ok: false, city: "germany", station: station, stopId: deStop || "", reason: res.status === 404 ? "station_not_found" : "http_error", status: res.status, message: "Transitous API 응답 오류 (" + res.status + ")", fallback: false, cached: false };
        }
        var rawList = Array.isArray(res.body.stopTimes) ? res.body.stopTimes : [];
        var all = normalizeTransitous(rawList);
        var allowed = job.modes === "ALL" ? null : (job.modes ? String(job.modes).toUpperCase().split(",") : TRANSITOUS_RAIL_MODES);
        var filtered = [];
        for (var i = 0; i < all.length; i++) {
          if (!allowed || !all[i].mode || allowed.indexOf(String(all[i].mode).toUpperCase()) !== -1) filtered.push(all[i]);
          if (filtered.length >= config.limit) break;
        }
        return {
          ok: true, city: "germany", station: station, stopId: deStop || "",
          center: deCenter || "", arrivals: filtered, count: filtered.length,
          source: "transitous-motis", badge: "live",
          note: "v6.db.transport.rest 는 2026년 가을 종료되어 Transitous(MOTIS) API로 대체했습니다. (무료·키 불필요)",
          fetchedAt: new Date().toISOString()
        };
      });
    }

    /* ── 서울/뉴욕: Worker 필수 (미설정 시 가짜 데이터 없이 실패 반환) ── */
    var workerBase = getWorkerBase();
    if (city === "seoul" || city === "nyc") {
      if (!workerBase) return Promise.resolve(workerNotConfigured(city, station));

      var workerUrl = "";
      if (city === "seoul") {
        if (mode === "bus") {
          var arsId = job.arsId || job.stopId || (job.resolved && job.resolved.arsId);
          if (!arsId) {
            return Promise.resolve({
              ok: false, city: "seoul", mode: "bus", station: station, reason: "missing_param",
              message: "서울 버스는 arsId(정류소 ARS-ID)가 필요합니다. 예: fetchArrivals({ city:'seoul', mode:'bus', arsId:'02222' })",
              fallback: false, cached: false
            });
          }
          job.displayId = arsId;
          workerUrl = workerBase + "/seoul/bus?arsId=" + encodeURIComponent(arsId);
        } else {
          var seoulStation = job.stopId || (job.resolved && job.resolved.id) || station;
          if (!seoulStation) return Promise.resolve(unknownStation("seoul", station, "서울"));
          job.displayId = seoulStation;
          workerUrl = workerBase + "/seoul/subway?station=" + encodeURIComponent(seoulStation);
        }
      } else { // nyc
        var nycEntry = job.resolved && job.resolved.raw;
        var stopIds = job.stopId || (nycEntry && nycEntry.ids ? nycEntry.ids.join(",") : "");
        var feed = job.feed || (nycEntry && nycEntry.feed) || "1234567";
        if (!stopIds) return Promise.resolve(unknownStation("nyc", station, "뉴욕"));
        job.displayId = stopIds;
        workerUrl = workerBase + "/nyc/subway?stop=" + encodeURIComponent(stopIds) + "&feed=" + encodeURIComponent(feed);
      }

      return fetchJson(workerUrl).then(function (res) {
        var body = res.body;
        if (res.ok && body && body.ok === true) {
          var arrivals = sanitizeArrivals(body.arrivals).slice(0, config.limit);
          return {
            ok: true, city: city, station: station, stopId: body.stopId || body.arsId || job.displayId || "",
            arrivals: arrivals, count: arrivals.length,
            source: body.source || "worker", worker: true, badge: "live",
            feeds: body.feeds || undefined, warnings: body.warnings || undefined,
            fetchedAt: body.fetchedAt || new Date().toISOString()
          };
        }
        var err = (body && (body.error || body.reason)) || ("http_" + res.status);
        return {
          ok: false, city: city, station: station, stopId: job.displayId || "",
          reason: err, error: err,
          missing: (body && body.missing) || undefined,
          message: (body && body.message) || ("Worker 응답 오류 (" + res.status + ")"),
          fallback: false, cached: false
        };
      });
    }

    return Promise.resolve({ ok: false, city: city, station: station, reason: "unsupported_city", message: "지원하지 않는 도시입니다.", fallback: false, cached: false });
  }

  /* ══════════════════════════════════════════════════════════════════════
   *  공개 API: fetchArrivals({ city, stationName, stopId, ... })
   * ══════════════════════════════════════════════════════════════════════ */
  function fetchArrivals(opts) {
    opts = opts || {};
    var cityRaw = opts.city == null ? "" : String(opts.city);
    var city = normalizeCity(cityRaw);
    var stationName = opts.stationName || opts.station || "";
    var mode = String(opts.mode || "subway").toLowerCase();

    if (!city) {
      return Promise.resolve({
        ok: false, city: cityRaw, station: stationName, reason: "unsupported_city",
        message: "지원 도시: london, berlin, germany, seoul, nyc (일본 도시는 공식 링크 안내)",
        fallback: false, cached: false
      });
    }

    if (city === "japan") {
      return Promise.resolve(japanFallback(cityRaw, stationName));
    }

    // 매핑 조회 (stopId 를 직접 준 경우는 매핑 없이도 진행)
    var found = null;
    if (stationName) found = resolveStation(city, stationName);
    var stationDisplay = found ? found.name : stationName;
    var resolved = null;
    if (found) {
      resolved = { id: found.entry.id, alt: found.entry.alt || null, lat: found.entry.lat, lon: found.entry.lon, ids: found.entry.ids || null, feed: found.entry.feed || null, raw: found.entry };
    }

    // 매핑 실패 + stopId/arsId/center 도 없으면 에러
    if (!resolved && !opts.stopId && !opts.arsId && !opts.center) {
      var label = { london: "런던", berlin: "베를린", germany: "독일", seoul: "서울", nyc: "뉴욕" }[city] || city;
      return Promise.resolve(unknownStation(city, stationName, label));
    }

    var displayStop = opts.stopId || opts.arsId || (resolved && (resolved.id || (resolved.ids && resolved.ids.join(",")))) || stationDisplay || "";
    var cacheKey = city + "|" + mode + "|" + normKey(displayStop);
    var cached = readCache(cacheKey, false);
    if (cached && !opts.forceRefresh) {
      return Promise.resolve(withMeta(cached, { cached: true, fallback: false }));
    }

    var job = {
      city: city, station: stationDisplay || stationName, mode: mode, resolved: resolved,
      stopId: opts.stopId || "", arsId: opts.arsId || "", feed: opts.feed || "", center: opts.center || "", modes: opts.modes || ""
    };

    return performFetch(job).then(function (result) {
      if (result && result.ok) {
        writeCache(cacheKey, result);
        return withMeta(result, { cached: false, fallback: false });
      }
      // 에러 시 오래된 캐시(최대 10분)로 폴백
      var stale = readCache(cacheKey, true);
      if (stale) {
        return withMeta(stale, { cached: true, stale: true, fallback: true, fallbackReason: (result && result.reason) || "error" });
      }
      return result;
    }).catch(function (err) {
      var reason = isAbortError(err) ? "timeout" : (err && err.name === "FetchUnavailable" ? "fetch_unavailable" : "network_error");
      var fail = {
        ok: false, city: city, station: stationDisplay || stationName, stopId: displayStop,
        reason: reason, error: reason, message: String((err && err.message) || err),
        fallback: false, cached: false
      };
      var stale2 = readCache(cacheKey, true);
      if (stale2) {
        return withMeta(stale2, { cached: true, stale: true, fallback: true, fallbackReason: reason });
      }
      return fail;
    });
  }

  return {
    version: VERSION,
    fetchArrivals: fetchArrivals,
    resolveStation: function (city, stationName) {
      var r = resolveStation(city, stationName);
      return r ? { name: r.name, entry: clone(r.entry) } : null;
    },
    setWorkerBase: setWorkerBase,
    getWorkerBase: getWorkerBase,
    configure: configure,
    clearCache: clearCache,
    normalizeTfl: normalizeTfl,
    normalizeBvg: normalizeBvg,
    normalizeTransitous: normalizeTransitous,
    japanFallback: japanFallback,
    tables: {
      london: LONDON_STATIONS,
      berlin: BERLIN_STATIONS,
      germany: GERMANY_STATIONS,
      seoul: SEOUL_STATIONS,
      nyc: NYC_STATIONS
    },
    config: { timeoutMs: DEFAULT_TIMEOUT_MS, cacheTtlMs: DEFAULT_CACHE_TTL_MS, limit: DEFAULT_LIMIT }
  };
});

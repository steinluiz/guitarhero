// Catálogo de músicas que aparecem na lista do menu.
// Para adicionar uma música, rode com a pasta do chart (Clone Hero) e o vídeo:
//   bun scripts/sync-song.ts <pasta-do-chart> <url-do-youtube> --write
// Ele mede offsetMs e videoRate contra o áudio do chart, copia o chart e a
// capa para apps/web/public/songs/<id>/ e acrescenta a entrada aqui.

export const SONGS = [
  {
    id: "mr-brightside",
    title: "Mr. Brightside",
    artist: "The Killers",
    album: "Hot Fuss",
    year: 2004,
    videoId: "gGdGFtwCNBE",
    // −120 ms parecia certo no meio da música, mas estava 3 batidas (3 × 60/148 s = 1216 ms) atrasado:
    // num riff que se repete, errar por batidas inteiras passa despercebido. A primeira nota denuncia.
    offsetMs: -1336,
    chart: "/songs/mr-brightside/notes.mid",
    cover: "/songs/mr-brightside/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "scar-tissue",
    title: "Scar Tissue",
    artist: "Red Hot Chili Peppers",
    album: "Californication",
    year: 1999,
    videoId: "mzJj5-lubeM",
    // Calibrado à mão pela primeira nota, o fim atrasava ~450 ms: o vídeo
    // roda 0,2% mais rápido que o áudio do chart. Medido com
    // scripts/sync-song.ts contra as faixas da Harmonix (38 de 41 janelas,
    // resíduo 3,9 ms); videoRate corrige a deriva.
    offsetMs: -3904,
    videoRate: 1.002042,
    chart: "/songs/scar-tissue/notes.mid",
    cover: "/songs/scar-tissue/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "toxicity",
    title: "Toxicity",
    artist: "System of a Down",
    album: "Toxicity",
    year: 2001,
    videoId: "4K9yi0jdm4M",
    // Medido contra as faixas da Harmonix: este remaster roda 0,177% mais
    // devagar, então o vídeo atrasa ~340 ms ao longo da música. videoRate
    // corrige isso; offsetMs é a diferença no início do chart.
    offsetMs: -5664,
    videoRate: 1.00177,
    chart: "/songs/toxicity/notes.mid",
    cover: "/songs/toxicity/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "lovers-rock",
    title: "Lovers Rock",
    artist: "TV Girl",
    album: "French Exit",
    year: 2014,
    videoId: "acfYQmCBsz8",
    // Medido por correlação cruzada do áudio do chart (song.opus) com o do
    // vídeo: o vídeo começa 2,287 s antes.
    offsetMs: -2287,
    chart: "/songs/lovers-rock/notes.chart",
    cover: "/songs/lovers-rock/album.jpg",
    charter: "InsaneOwO",
  },
  {
    id: "not-allowed",
    title: "Not Allowed",
    artist: "TV Girl",
    album: "Who Really Cares",
    year: 2016,
    videoId: "r0xTqwKMOyk",
    // Medido por correlação cruzada do áudio do chart (song.opus) com o do
    // vídeo: o vídeo começa 2,417 s antes.
    offsetMs: -2417,
    chart: "/songs/not-allowed/notes.chart",
    cover: "/songs/not-allowed/album.jpg",
    charter: "XEntombmentX",
  },
  {
    id: "seven-nation-army",
    title: "Seven Nation Army",
    artist: "The White Stripes",
    album: "Elephant",
    year: 2003,
    videoId: "0J2QdDbelmY",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 4 ms).
    offsetMs: -1045,
    chart: "/songs/seven-nation-army/notes.mid",
    cover: "/songs/seven-nation-army/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "livin-on-a-prayer",
    title: "Livin' on a Prayer",
    artist: "Bon Jovi",
    album: "Slippery When Wet",
    year: 1986,
    videoId: "lDK9QqIzhwk",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -387,
    videoRate: 1.000748,
    chart: "/songs/livin-on-a-prayer/notes.mid",
    cover: "/songs/livin-on-a-prayer/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "everlong",
    title: "Everlong",
    artist: "Foo Fighters",
    album: "The Colour and the Shape",
    year: 1997,
    videoId: "eBG7P-K-r1Y",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -2091,
    videoRate: 0.998872,
    chart: "/songs/everlong/notes.mid",
    cover: "/songs/everlong/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "basket-case",
    title: "Basket Case",
    artist: "Green Day",
    album: "Dookie",
    year: 1994,
    videoId: "AJDiYxKSAqQ",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 5 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -4083,
    videoRate: 1.001759,
    chart: "/songs/basket-case/notes.mid",
    cover: "/songs/basket-case/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "enter-sandman",
    title: "Enter Sandman",
    artist: "Metallica",
    album: "Metallica",
    year: 1991,
    videoId: "XZuM4zFg-60",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 11 ms).
    // O sync marcou confiança baixa (33 de 63 janelas), mas as janelas fora
    // da reta só têm correlação fraca: a mixagem do Rock Band difere do
    // remaster. As que casam dão −3,66 a −3,70 s do início ao fim.
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -3697,
    videoRate: 1.000066,
    chart: "/songs/enter-sandman/notes.mid",
    cover: "/songs/enter-sandman/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "american-idiot",
    title: "American Idiot",
    artist: "Green Day",
    album: "American Idiot",
    year: 2004,
    videoId: "Ee_uujKuJMI",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 0 ms).
    offsetMs: -4751,
    chart: "/songs/american-idiot/notes.mid",
    cover: "/songs/american-idiot/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "black-hole-sun",
    title: "Black Hole Sun",
    artist: "Soundgarden",
    album: "Superunknown",
    year: 1994,
    videoId: "Y6Kz6aXsBSs",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 4 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -4353,
    videoRate: 1.000738,
    chart: "/songs/black-hole-sun/notes.mid",
    cover: "/songs/black-hole-sun/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "bring-me-to-life",
    title: "Bring Me to Life",
    artist: "Evanescence",
    album: "Fallen",
    year: 2003,
    videoId: "ltoaQo2ynSo",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 1 ms).
    offsetMs: 69,
    chart: "/songs/bring-me-to-life/notes.mid",
    cover: "/songs/bring-me-to-life/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "come-together",
    title: "Come Together",
    artist: "The Beatles",
    album: "Abbey Road",
    year: 19696,
    videoId: "45cYwDMibGo",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 9 ms).
    offsetMs: -3971,
    chart: "/songs/come-together/notes.mid",
    cover: "/songs/come-together/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "creep",
    title: "Creep",
    artist: "Radiohead",
    album: "Pablo Honey",
    year: 1993,
    videoId: "CZnj4pbYdmw",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 3 ms).
    offsetMs: -3990,
    chart: "/songs/creep/notes.mid",
    cover: "/songs/creep/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "eye-of-the-tiger",
    title: "Eye of the Tiger",
    artist: "Survivor",
    album: "Eye of the Tiger",
    year: 1982,
    videoId: "btPJPFnesV4",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -3733,
    videoRate: 1.000357,
    chart: "/songs/eye-of-the-tiger/notes.mid",
    cover: "/songs/eye-of-the-tiger/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "killing-in-the-name",
    title: "Killing in the Name",
    artist: "Rage Against the Machine",
    album: "Rage Against the Machine",
    year: 1992,
    videoId: "bWXazVhlyxQ",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -3892,
    videoRate: 1.001843,
    chart: "/songs/killing-in-the-name/notes.mid",
    cover: "/songs/killing-in-the-name/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "song-2",
    title: "Song 2",
    artist: "Blur",
    album: "Blur",
    year: 1997,
    videoId: "SSbBvKaM6sk",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    offsetMs: -1666,
    chart: "/songs/song-2/notes.mid",
    cover: "/songs/song-2/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "under-the-bridge",
    title: "Under the Bridge",
    artist: "Red Hot Chili Peppers",
    album: "Blood Sugar Sex Magik",
    year: 1991,
    videoId: "GLvohMXgcBo",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 5 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: -5973,
    videoRate: 1.000777,
    chart: "/songs/under-the-bridge/notes.mid",
    cover: "/songs/under-the-bridge/album.jpg",
    charter: "Harmonix",
  },
  {
    id: "wonderwall",
    title: "Wonderwall",
    artist: "Oasis",
    album: "(What's the Story) Morning Glory?",
    year: 1995,
    videoId: "6hzrDeceEKc",
    // Sincronizado automaticamente em 2026-12-12 (resíduo 2 ms).
    // videoRate corrige a diferença de velocidade entre o vídeo e o chart.
    offsetMs: 10846,
    videoRate: 1.001355,
    chart: "/songs/wonderwall/notes.mid",
    cover: "/songs/wonderwall/album.jpg",
    charter: "Harmonix",
  },
];

export type CatalogSong = (typeof SONGS)[number];

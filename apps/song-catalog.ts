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
    // Calibrado no ?dev pela primeira nota (chart: 5,421 s → vídeo: ~1,5 s).
    offsetMs: -3921,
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
];

export type CatalogSong = (typeof SONGS)[number];

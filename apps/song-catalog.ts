// Catálogo de músicas que aparecem na lista do menu.
// Para adicionar uma música: coloque notes.mid (ou notes.chart) e a capa em
// public/songs/<id>/ e acrescente uma entrada aqui.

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
    videoId: "iywaBOMvYLI",
    // ESTIMATIVA, falta calibrar no ?dev: primeira nota do chart em 6,275 s, guitarra no vídeo suposta em ~1,5 s.
    offsetMs: -4775,
    chart: "/songs/toxicity/notes.mid",
    cover: "/songs/toxicity/album.jpg",
    charter: "Harmonix",
  },
];

export type CatalogSong = (typeof SONGS)[number];

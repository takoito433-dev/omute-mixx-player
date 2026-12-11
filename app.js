const FALLBACK_COVER = "./icons/cover-placeholder.svg";
const audio = document.querySelector("#audio");
const list = document.querySelector("#trackList");
const player = document.querySelector("#player");
const $ = (selector) => document.querySelector(selector);
let tracks = [];
let currentIndex = -1;
let deferredInstall = null;
let showFavoritesOnly = false;
const favorites = new Set(JSON.parse(localStorage.getItem("omute-favorites") || "[]"));

const formatTime = (seconds) => {
  if (!Number.isFinite(seconds)) return "0:00";
  return Math.floor(seconds / 60) + ":" + String(Math.floor(seconds % 60)).padStart(2, "0");
};
function saveFavorites() {
  localStorage.setItem("omute-favorites", JSON.stringify([...favorites]));
}
function isFavorite(track) { return favorites.has(track.id); }
function setStatus(message) { $("#playerStatus").textContent = message; }

function setFilter(favoritesOnly) {
  showFavoritesOnly = favoritesOnly;
  $("#filterAll").classList.toggle("active", !favoritesOnly);
  $("#filterFavorites").classList.toggle("active", favoritesOnly);
  $("#filterAll").setAttribute("aria-pressed", String(!favoritesOnly));
  $("#filterFavorites").setAttribute("aria-pressed", String(favoritesOnly));
  $("#listHeading").textContent = favoritesOnly ? "Избранное" : "Все песни";
  renderTracks();
}

function renderTracks() {
  const query = $("#search").value.trim().toLocaleLowerCase("ru");
  const filtered = tracks.map((track, index) => ({...track, index})).filter(track => {
    const matchesText = (track.title + " " + (track.artist || "")).toLocaleLowerCase("ru").includes(query);
    return matchesText && (!showFavoritesOnly || isFavorite(track));
  });
  const count = filtered.length;
  $("#trackCount").textContent = count + (count === 1 ? " трек" : count >= 2 && count <= 4 ? " трека" : " треков");
  $("#emptyState").hidden = count !== 0;
  $("#emptyTitle").textContent = showFavoritesOnly ? "Пока нет избранных песен" : "Музыка скоро появится";
  $("#emptyMessage").textContent = showFavoritesOnly ? "Отмечайте понравившиеся композиции сердечком." : "Каталог OMUTE.MIXX готовится к запуску.";
  list.innerHTML = "";

  for (const track of filtered) {
    const row = document.createElement("article");
    row.className = "track" + (track.index === currentIndex ? " active" : "");
    const cover = document.createElement("img");
    cover.className = "cover";
    cover.src = track.cover || FALLBACK_COVER;
    cover.alt = "";
    cover.onerror = () => { cover.src = FALLBACK_COVER; };

    const info = document.createElement("div");
    info.className = "track-info";
    const title = document.createElement("strong");
    title.textContent = track.title;
    const artist = document.createElement("span");
    artist.textContent = track.artist || "P. YARENKOV";
    info.append(title, artist);

    const actions = document.createElement("div");
    actions.className = "track-actions";
    const favoriteButton = document.createElement("button");
    favoriteButton.className = "icon-button";
    favoriteButton.textContent = isFavorite(track) ? "♥" : "♡";
    favoriteButton.setAttribute("aria-label", "Добавить или убрать из избранного");
    favoriteButton.addEventListener("click", () => {
      isFavorite(track) ? favorites.delete(track.id) : favorites.add(track.id);
      saveFavorites();
      renderTracks();
      if (currentIndex === track.index) updateFavoriteButton();
    });

    const playButton = document.createElement("button");
    playButton.className = "icon-button track-play";
    playButton.textContent = "▶";
    playButton.setAttribute("aria-label", "Слушать");
    playButton.addEventListener("click", () => playTrack(track.index));
    actions.append(favoriteButton, playButton);
    row.append(cover, info, actions);
    list.append(row);
  }
}

function updateFavoriteButton() {
  const track = tracks[currentIndex];
  $("#favoriteBtn").textContent = track && isFavorite(track) ? "♥" : "♡";
}
function updateMediaSession(track) {
  if (!("mediaSession" in navigator)) return;
  try {
    const artwork = track.cover && !track.cover.endsWith(".svg")
      ? [{src: track.cover, sizes: "512x512", type: track.cover.endsWith(".png") ? "image/png" : "image/jpeg"}]
      : [];
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist || "P. YARENKOV",
      album: "OMUTE.MIXX",
      artwork
    });
    navigator.mediaSession.setActionHandler("play", () => audio.play());
    navigator.mediaSession.setActionHandler("pause", () => audio.pause());
    navigator.mediaSession.setActionHandler("previoustrack", previousTrack);
    navigator.mediaSession.setActionHandler("nexttrack", nextTrack);
    navigator.mediaSession.setActionHandler("seekbackward", () => audio.currentTime = Math.max(0, audio.currentTime - 10));
    navigator.mediaSession.setActionHandler("seekforward", () => audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 10));
  } catch (error) {
    console.info("Media Session support is limited", error);
  }
}
async function playTrack(index) {
  const track = tracks[index];
  if (!track) return;
  currentIndex = index;
  player.hidden = false;
  $("#playerTitle").textContent = track.title;
  $("#playerArtist").textContent = track.artist || "P. YARENKOV";
  $("#playerCover").src = track.cover || FALLBACK_COVER;
  $("#playerCover").onerror = () => { $("#playerCover").src = FALLBACK_COVER; };
  updateFavoriteButton();
  renderTracks();

  if (!track.audio || track.audio.includes("PASTE_DIRECT_MP3_URL_HERE")) {
    setStatus("Подключаем аудиофайл из Облака Mail.");
    return;
  }
  audio.src = track.audio;
  audio.load();
  updateMediaSession(track);
  setStatus("Загрузка…");
  try {
    await audio.play();
    setStatus("");
  } catch (error) {
    const mediaCode = audio.error ? audio.error.code : "нет";
    const details = error && error.message ? error.message : String(error);
    setStatus("Ошибка запуска: " + details + ". Код аудио: " + mediaCode + ".");
    console.warn("OMUTE play() rejected", {
      name: error && error.name,
      message: details,
      mediaCode,
      currentSrc: audio.currentSrc,
      networkState: audio.networkState,
      readyState: audio.readyState
    });
  }
}
function nextTrack() {
  if (tracks.length) playTrack((currentIndex + 1) % tracks.length);
}
function previousTrack() {
  if (!tracks.length) return;
  if (audio.currentTime > 3) { audio.currentTime = 0; return; }
  playTrack((currentIndex - 1 + tracks.length) % tracks.length);
}

$("#filterAll").addEventListener("click", () => setFilter(false));
$("#filterFavorites").addEventListener("click", () => setFilter(true));
$("#playBtn").addEventListener("click", async () => {
  if (!audio.src && tracks.length) { await playTrack(currentIndex < 0 ? 0 : currentIndex); return; }
  if (audio.paused) {
    try { await audio.play(); } catch (error) { setStatus("Не удалось воспроизвести."); }
  } else audio.pause();
});
$("#nextBtn").addEventListener("click", nextTrack);
$("#prevBtn").addEventListener("click", previousTrack);
$("#favoriteBtn").addEventListener("click", () => {
  const track = tracks[currentIndex];
  if (!track) return;
  isFavorite(track) ? favorites.delete(track.id) : favorites.add(track.id);
  saveFavorites();
  updateFavoriteButton();
  renderTracks();
});
$("#downloadBtn").addEventListener("click", () => {
  const track = tracks[currentIndex];
  if (!track || !track.audio || track.audio.includes("PASTE_DIRECT_MP3_URL_HERE")) {
    setStatus("Ссылка на скачивание ещё не подключена.");
    return;
  }
  const link = document.createElement("a");
  link.href = track.audio;
  link.download = (track.title || "OMUTE.MIXX-track") + ".mp3";
  link.target = "_blank";
  link.rel = "noopener";
  link.click();
});
$("#search").addEventListener("input", renderTracks);
$("#seek").addEventListener("input", () => {
  if (Number.isFinite(audio.duration)) audio.currentTime = Number($("#seek").value) / 1000 * audio.duration;
});
audio.addEventListener("timeupdate", () => {
  $("#currentTime").textContent = formatTime(audio.currentTime);
  $("#duration").textContent = formatTime(audio.duration);
  if (Number.isFinite(audio.duration)) $("#seek").value = String(audio.currentTime / audio.duration * 1000);
});
audio.addEventListener("play", () => {
  $("#playBtn").textContent = "Ⅱ";
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
});
audio.addEventListener("pause", () => {
  $("#playBtn").textContent = "▶";
  if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
});
audio.addEventListener("ended", nextTrack);
audio.addEventListener("error", () => {
  const err = audio.error;
  const code = err ? err.code : "unknown";
  const messages = {
    1: "Загрузка аудио отменена (MEDIA_ERR_ABORTED).",
    2: "Сетевая ошибка при получении MP3 (MEDIA_ERR_NETWORK).",
    3: "Формат или кодирование аудио не поддерживается (MEDIA_ERR_DECODE).",
    4: "Браузер не распознал аудиофайл или источник недоступен (MEDIA_ERR_SRC_NOT_SUPPORTED)."
  };
  setStatus((messages[code] || "Неизвестная ошибка аудио") + " Код: " + code + ". Ссылка получена, проверяем совместимость потока.");
  console.warn("OMUTE audio diagnostic", {
    code,
    message: err?.message || "",
    currentSrc: audio.currentSrc,
    networkState: audio.networkState,
    readyState: audio.readyState
  });
});
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  deferredInstall = event;
  $("#installBtn").hidden = false;
});
$("#installBtn").addEventListener("click", async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice;
  deferredInstall = null;
  $("#installBtn").hidden = true;
});

async function init() {
  try {
    const response = await fetch("./catalog.json", {cache: "no-store"});
    if (!response.ok) throw new Error("catalog.json is missing");
    const data = await response.json();
    tracks = Array.isArray(data.tracks) ? data.tracks : [];
  } catch (error) {
    console.warn(error);
    tracks = [];
  }
  renderTracks();
  if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
    navigator.serviceWorker.register("./sw.js").catch(console.warn);
  }
}
init();
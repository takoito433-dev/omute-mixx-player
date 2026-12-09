/* Add tracks in catalog.json. Each item needs title, artist and audio URL. */
const FALLBACK_COVER = "./icons/cover-placeholder.svg";
const audio = document.querySelector("#audio");
const list = document.querySelector("#trackList");
const player = document.querySelector("#player");
const $ = (s) => document.querySelector(s);
let tracks = [];
let currentIndex = -1;
let deferredInstall = null;
const favorites = new Set(JSON.parse(localStorage.getItem("omute-favorites") || "[]"));

const safeText = (value) => String(value ?? "");
const formatTime = (seconds) => {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60), s = Math.floor(seconds % 60);
  return m + ":" + String(s).padStart(2, "0");
};
function saveFavorites(){ localStorage.setItem("omute-favorites", JSON.stringify([...favorites])); }
function isFavorite(track){ return favorites.has(track.id); }
function setStatus(message){ $("#playerStatus").textContent = message; }

function renderTracks(){
  const query = $("#search").value.trim().toLocaleLowerCase("ru");
  const filtered = tracks.map((track,index)=>({...track,index})).filter(t =>
    (t.title + " " + (t.artist || "")).toLocaleLowerCase("ru").includes(query));
  $("#trackCount").textContent = tracks.length + (tracks.length === 1 ? " трек" : tracks.length >= 2 && tracks.length <= 4 ? " трека" : " треков");
  $("#emptyState").hidden = filtered.length !== 0;
  list.innerHTML = "";
  for(const track of filtered){
    const row = document.createElement("article");
    row.className = "track" + (track.index === currentIndex ? " active" : "");
    const cover = document.createElement("img"); cover.className="cover"; cover.src=track.cover || FALLBACK_COVER; cover.alt="";
    cover.onerror=()=>{cover.src=FALLBACK_COVER};
    const info=document.createElement("div"); info.className="track-info";
    const title=document.createElement("strong"); title.textContent=track.title;
    const artist=document.createElement("span"); artist.textContent=track.artist || "P. YARENKOV";
    info.append(title,artist);
    const actions=document.createElement("div"); actions.className="track-actions";
    const fav=document.createElement("button"); fav.className="icon-button"; fav.textContent=isFavorite(track)?"♥":"♡"; fav.setAttribute("aria-label","Избранное");
    fav.addEventListener("click",()=>{isFavorite(track)?favorites.delete(track.id):favorites.add(track.id);saveFavorites();renderTracks();if(currentIndex===track.index)updateFavoriteButton()});
    const play=document.createElement("button"); play.className="icon-button track-play"; play.textContent="▶"; play.setAttribute("aria-label","Слушать");
    play.addEventListener("click",()=>playTrack(track.index));
    actions.append(fav,play); row.append(cover,info,actions); list.append(row);
    row.addEventListener("dblclick",()=>playTrack(track.index));
  }
}
function updateFavoriteButton(){ const t=tracks[currentIndex]; $("#favoriteBtn").textContent=t&&isFavorite(t)?"♥":"♡"; }
function updateMediaSession(track){
  if(!("mediaSession" in navigator)) return;
  try{
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title, artist: track.artist || "P. YARENKOV",
      album: "OMUTE.MIXX", artwork: [{src:track.cover || FALLBACK_COVER,sizes:"512x512",type:"image/png"}]
    });
    navigator.mediaSession.setActionHandler("play",()=>audio.play());
    navigator.mediaSession.setActionHandler("pause",()=>audio.pause());
    navigator.mediaSession.setActionHandler("previoustrack",previousTrack);
    navigator.mediaSession.setActionHandler("nexttrack",nextTrack);
    navigator.mediaSession.setActionHandler("seekbackward",()=>audio.currentTime=Math.max(0,audio.currentTime-10));
    navigator.mediaSession.setActionHandler("seekforward",()=>audio.currentTime=Math.min(audio.duration||0,audio.currentTime+10));
  }catch(e){console.info("Media Session support is limited",e)}
}
async function playTrack(index){
  const track=tracks[index]; if(!track) return;
  currentIndex=index; player.hidden=false;
  audio.src=track.audio; audio.load();
  $("#playerTitle").textContent=track.title; $("#playerArtist").textContent=track.artist || "P. YARENKOV";
  $("#playerCover").src=track.cover || FALLBACK_COVER; $("#playerCover").onerror=()=>$("#playerCover").src=FALLBACK_COVER;
  updateFavoriteButton(); updateMediaSession(track); renderTracks();
  setStatus("Загрузка…");
  try{await audio.play();$("#playBtn").textContent="Ⅱ";setStatus("")}
  catch(error){setStatus("Не удалось запустить. Проверьте ссылку на аудио.");console.warn(error)}
}
function nextTrack(){if(!tracks.length)return;playTrack((currentIndex+1)%tracks.length)}
function previousTrack(){if(!tracks.length)return;if(audio.currentTime>3){audio.currentTime=0;return}playTrack((currentIndex-1+tracks.length)%tracks.length)}
$("#playBtn").addEventListener("click",async()=>{if(!audio.src&&tracks.length){await playTrack(0);return}if(audio.paused){try{await audio.play()}catch(e){setStatus("Не удалось воспроизвести")}}else audio.pause()});
$("#nextBtn").addEventListener("click",nextTrack); $("#prevBtn").addEventListener("click",previousTrack);
$("#favoriteBtn").addEventListener("click",()=>{const t=tracks[currentIndex];if(!t)return;isFavorite(t)?favorites.delete(t.id):favorites.add(t.id);saveFavorites();updateFavoriteButton();renderTracks()});
$("#downloadBtn").addEventListener("click",()=>{const t=tracks[currentIndex];if(!t)return;const a=document.createElement("a");a.href=t.audio;a.download=(t.title||"track")+".mp3";a.target="_blank";a.rel="noopener";a.click()});
$("#search").addEventListener("input",renderTracks);
$("#seek").addEventListener("input",()=>{if(Number.isFinite(audio.duration))audio.currentTime=(Number($("#seek").value)/1000)*audio.duration});
audio.addEventListener("timeupdate",()=>{$("#currentTime").textContent=formatTime(audio.currentTime);$("#duration").textContent=formatTime(audio.duration);if(Number.isFinite(audio.duration))$("#seek").value=String(audio.currentTime/audio.duration*1000)});
audio.addEventListener("play",()=>{$("#playBtn").textContent="Ⅱ";if("mediaSession"in navigator)navigator.mediaSession.playbackState="playing"});
audio.addEventListener("pause",()=>{$("#playBtn").textContent="▶";if("mediaSession"in navigator)navigator.mediaSession.playbackState="paused"});
audio.addEventListener("ended",nextTrack);
audio.addEventListener("error",()=>setStatus("Ошибка загрузки аудио. Возможно, ссылка Mail не поддерживает потоковое воспроизведение."));
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();deferredInstall=event;$("#installBtn").hidden=false});
$("#installBtn").addEventListener("click",async()=>{if(!deferredInstall)return;deferredInstall.prompt();await deferredInstall.userChoice;deferredInstall=null;$("#installBtn").hidden=true});

async function init(){
  try{
    const response=await fetch("./catalog.json",{cache:"no-store"});
    if(!response.ok)throw new Error("catalog.json is missing");
    const data=await response.json();
    tracks=Array.isArray(data.tracks)?data.tracks:[];
  }catch(error){console.warn(error);tracks=[]}
  renderTracks();
  if("serviceWorker"in navigator && location.protocol.startsWith("http"))navigator.serviceWorker.register("./sw.js").catch(console.warn);
}
init();
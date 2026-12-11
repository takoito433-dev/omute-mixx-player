import json
import re
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlparse, urlencode, quote

CATALOG = Path("catalog.json")
API = "https://cloud.mail.ru/api"
DISPATCHER = "https://cloud.mail.ru/api/v2/dispatcher?api=2&email=anonym&x-email=anonym"
USER_AGENT = "Mozilla/5.0 (compatible; OMUTE.MIXX-Player/1.0)"


def get_json(url: str) -> dict:
    request = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urlopen(request, timeout=30) as response:
        return json.loads(response.read().decode("utf-8"))


def get_text(url: str) -> str:
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8", errors="replace")


def resolve_stream_base() -> str:
    # The public page includes the current weblink_get shard URL.
    page = get_text("https://cloud.mail.ru/")
    match = re.search(r'"weblink_get"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"([^"]+)"', page)
    if match:
        return match.group(1).rstrip("/")

    data = get_json(DISPATCHER)
    entries = data.get("body", {}).get("weblink_get") or []
    if not entries or not entries[0].get("url"):
        raise RuntimeError("Mail Cloud did not return a weblink_get URL")
    return entries[0]["url"].rstrip("/")


def public_root(public_url: str) -> str:
    parsed = urlparse(public_url)
    parts = [part for part in parsed.path.split("/") if part]
    if parsed.scheme != "https" or parsed.netloc != "cloud.mail.ru" or len(parts) < 3 or parts[0] != "public":
        raise ValueError(f"Expected a public Mail folder/file link, got: {public_url}")
    return "/".join(parts[1:3])


def list_public(weblink: str) -> dict:
    params = urlencode({
        "weblink": weblink,
        "sort": "name",
        "order": "asc",
        "offset": "0",
        "limit": "500",
        "version": "4",
    })
    return get_json(f"{API}/v4/public/list?{params}")


def collect_files(weblink: str, prefix: str = "", seen=None) -> list:
    if seen is None:
        seen = set()
    if weblink in seen:
        return []
    seen.add(weblink)

    data = list_public(weblink)
    files = []
    for item in data.get("list", []):
        name = item.get("name", "")
        item_link = item.get("weblink")
        if not item_link:
            continue
        relpath = f"{prefix}/{name}" if prefix else name
        if item.get("type") == "folder":
            files.extend(collect_files(item_link, relpath, seen))
        else:
            files.append({"name": name, "path": relpath, "weblink": item_link, "size": item.get("size")})
    return files


def normalized(value: str) -> str:
    return re.sub(r"[^a-zа-яё0-9]+", "", value.lower().replace("ё", "е"))


def choose_audio_file(track: dict, files: list) -> dict:
    audio_files = [item for item in files if item["name"].lower().endswith((".mp3", ".m4a", ".aac", ".ogg", ".wav"))]
    requested = track.get("mailFileName")
    if requested:
        matches = [item for item in audio_files if item["name"].lower() == requested.lower()]
        if matches:
            return matches[0]
        raise RuntimeError(f"mailFileName '{requested}' not found in shared folder")
    title = normalized(track.get("title", ""))
    matches = [item for item in audio_files if title and title in normalized(Path(item["name"]).stem)]
    if len(matches) == 1:
        return matches[0]
    if len(audio_files) == 1:
        return audio_files[0]
    names = ", ".join(item["name"] for item in audio_files[:20]) or "no audio files"
    raise RuntimeError(
        f"Cannot uniquely match track '{track.get('title')}' to a file in the shared folder. "
        f"Set mailFileName in catalog.json. Audio files: {names}"
    )


def direct_url(stream_base: str, item_weblink: str) -> str:
    safe_path = "/".join(quote(part, safe="") for part in item_weblink.strip("/").split("/"))
    return f"{stream_base}/{safe_path}"


def validate_audio(url: str) -> None:
    request = Request(
        url,
        headers={"User-Agent": USER_AGENT, "Range": "bytes=0-4095"},
        method="GET",
    )
    with urlopen(request, timeout=30) as response:
        content_type = (response.headers.get("Content-Type") or "").lower()
        sample = response.read(4096)
        if response.status not in (200, 206):
            raise RuntimeError(f"Audio check returned HTTP {response.status}")
        if "text/html" in content_type or "application/json" in content_type:
            raise RuntimeError(f"Mail returned {content_type}, not an audio file")
        looks_like_audio = (
            sample.startswith(b"ID3")
            or any(sample[i] == 0xFF and (sample[i + 1] & 0xE0) == 0xE0 for i in range(max(0, len(sample) - 1)))
        )
        if not content_type.startswith("audio/") and not looks_like_audio:
            raise RuntimeError(
                f"Resolved URL did not return recognizable audio (Content-Type: {content_type or 'unknown'})"
            )


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    stream_base = resolve_stream_base()
    changed = False
    folder_cache = {}

    for track in catalog.get("tracks", []):
        public_url = track.get("mailPublic")
        if not public_url:
            continue
        root = public_root(public_url)
        if root not in folder_cache:
            folder_cache[root] = collect_files(root)
        item = choose_audio_file(track, folder_cache[root])
        audio_url = direct_url(stream_base, item["weblink"])
        validate_audio(audio_url)
        if track.get("audio") != audio_url:
            track["audio"] = audio_url
            changed = True
        print(f"Verified audio for '{track.get('title')}': {item['path']}")

    if changed:
        CATALOG.write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print("Updated catalog.json with verified direct audio URLs.")
    else:
        print("All verified audio URLs are already current.")


if __name__ == "__main__":
    main()

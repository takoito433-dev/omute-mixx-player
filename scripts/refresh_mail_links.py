import json
import re
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlparse, quote

CATALOG = Path("catalog.json")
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
    # Mail Cloud exposes a short-lived weblink_get endpoint in its public page settings.
    page = get_text("https://cloud.mail.ru/")
    match = re.search(r'"weblink_get"\s*:\s*\[\s*\{[^}]*"url"\s*:\s*"([^"]+)"', page)
    if match:
        return match.group(1).rstrip("/")

    data = get_json(DISPATCHER)
    entries = data.get("body", {}).get("weblink_get") or []
    if not entries or not entries[0].get("url"):
        raise RuntimeError("Mail Cloud did not return a weblink_get URL")
    return entries[0]["url"].rstrip("/")


def direct_url(stream_base: str, public_url: str) -> str:
    parsed = urlparse(public_url)
    parts = [part for part in parsed.path.split("/") if part]
    if parsed.scheme != "https" or parsed.netloc != "cloud.mail.ru" or len(parts) != 3 or parts[0] != "public":
        raise ValueError(f"Expected a public Mail file link, got: {public_url}")
    # For an individual public file, append its two path components to weblink_get.
    suffix = "/".join(quote(part, safe="") for part in parts[1:])
    return f"{stream_base.rstrip('/')}/{suffix}"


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
            or any(
                sample[i] == 0xFF and (sample[i + 1] & 0xE0) == 0xE0
                for i in range(max(0, len(sample) - 1))
            )
        )
        if not content_type.startswith("audio/") and not looks_like_audio:
            raise RuntimeError(
                f"Resolved URL did not return recognizable audio "
                f"(Content-Type: {content_type or 'unknown'})"
            )


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    stream_base = resolve_stream_base()
    changed = False

    for track in catalog.get("tracks", []):
        public_url = track.get("mailPublic")
        if not public_url:
            continue
        audio_url = direct_url(stream_base, public_url)
        validate_audio(audio_url)
        if track.get("audio") != audio_url:
            track["audio"] = audio_url
            changed = True
        print(f"Verified direct audio for '{track.get('title')}'")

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

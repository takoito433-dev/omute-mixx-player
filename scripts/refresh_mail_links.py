import json
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlparse

CATALOG = Path("catalog.json")
DISPATCHER = "https://cloud.mail.ru/api/v2/dispatcher?api=2&email=mail%40mail.ru&_=86400"
USER_AGENT = "OMUTE.MIXX-PLAYER/1.0"


def get_json(url: str) -> dict:
    request = Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen(request, timeout=25) as response:
        return json.loads(response.read().decode("utf-8"))


def resolve_stream_base() -> str:
    data = get_json(DISPATCHER)
    entries = data.get("body", {}).get("weblink_get") or []
    if not entries or not entries[0].get("url"):
        raise RuntimeError("Mail Cloud did not return a weblink_get URL")
    return entries[0]["url"].rstrip("/")


def file_key(public_url: str) -> str:
    parsed = urlparse(public_url)
    parts = [part for part in parsed.path.split("/") if part]
    if parsed.scheme != "https" or parsed.netloc != "cloud.mail.ru" or len(parts) < 2:
        raise ValueError(f"Unexpected public Mail link: {public_url}")
    return "/".join(parts[-2:])


def validate_audio(url: str) -> None:
    request = Request(
        url,
        headers={"User-Agent": USER_AGENT, "Range": "bytes=0-1"},
        method="GET",
    )
    with urlopen(request, timeout=25) as response:
        content_type = (response.headers.get("Content-Type") or "").lower()
        if response.status not in (200, 206):
            raise RuntimeError(f"Stream check returned HTTP {response.status}")
        if "text/html" in content_type or "application/json" in content_type:
            raise RuntimeError(f"Mail returned {content_type}, not an audio file")


def main() -> None:
    catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
    stream_base = resolve_stream_base()
    changed = False

    for track in catalog.get("tracks", []):
        public_url = track.get("mailPublic")
        if not public_url:
            continue
        direct_url = f"{stream_base}/{file_key(public_url)}"
        validate_audio(direct_url)
        if track.get("audio") != direct_url:
            track["audio"] = direct_url
            changed = True
        print(f"Checked audio source for: {track.get('title', track.get('id', 'untitled'))}")

    if changed:
        CATALOG.write_text(
            json.dumps(catalog, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        print("Updated catalog.json with freshly resolved Mail stream URLs.")
    else:
        print("All resolved URLs are already current.")


if __name__ == "__main__":
    main()

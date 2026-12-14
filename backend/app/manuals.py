import re
from uuid import uuid4

from fastapi import HTTPException

from . import workspace
from .amap import timestamp
from .schemas import ManualInput


def sections(text: str) -> list[dict]:
    """Split plain text/Markdown into short citable passages, retaining line numbers."""
    lines = []
    result = []
    heading = "正文"
    start = 1
    end = 1

    def flush():
        if lines:
            content = "\n".join(lines).strip()
            for offset in range(0, len(content), 800):
                result.append({
                    "title": heading,
                    "reference": f"第 {start}–{end} 行",
                    "text": content[offset:offset + 800],
                })
            lines.clear()

    for index, line in enumerate(text.splitlines(), 1):
        marker = re.match(r"^#{1,6}\s+(.+)", line)
        if marker:
            flush()
            heading = marker.group(1).strip()[:100]
        elif not line.strip():
            flush()
        else:
            if not lines:
                start = index
            end = index
            lines.append(line)
    flush()
    if not result:
        raise HTTPException(422, "没有读到可检索的正文，请补充手册内容。")
    return result


def add(project_id: str, manual: ManualInput):
    record = manual.model_dump(mode="json", exclude={"text"})
    record.update(
        id=uuid4().hex,
        demo=False,
        added_at=timestamp(),
        sections=sections(manual.text),
    )
    with workspace.change(project_id) as state:
        state["manuals"].append(record)
    return workspace.view(state)


def select(state: dict, manual_id: str):
    for manual in state["manuals"]:
        if manual["id"] == manual_id:
            return manual
    raise HTTPException(404, "当前项目内没有这份手册。")


def terms(text: str) -> set[str]:
    result = set(re.findall(r"[a-z0-9_-]{2,}", text.lower()))
    for part in re.findall(r"[\u3400-\u9fff]+", text):
        result.update(part[i:i + 2] for i in range(len(part) - 1))
    return result


def lookup(state: dict, manual_id: str, query: str):
    manual = select(state, manual_id)
    keywords = terms(query)
    query = query.strip().lower()
    hits = []
    if keywords:
        for section in manual["sections"]:
            title = section["title"]
            body = section["text"]
            text = f"{title}\n{body}".lower()
            exact = query in text
            matches = keywords & terms(text)
            if not exact and len(matches) < max(1, min(3, (len(keywords) + 3) // 4)):
                continue
            score = 8 * exact + 3 * len(keywords & terms(title)) + len(matches)
            hits.append((score, section))
    hits.sort(key=lambda match: match[0], reverse=True)
    return {
        "manual": {key: val for key, val in manual.items() if key != "sections"},
        "matches": [section for _, section in hits[:4]],
    }

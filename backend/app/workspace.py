"""Local project storage. Revisions and incident changes share a transaction."""

import json
import sqlite3
import time
from contextlib import closing, contextmanager
from pathlib import Path
from uuid import uuid4

from fastapi import HTTPException

from .config import get_settings

SEED_PATH = Path(__file__).with_name("demo.json")


def connection():
    settings = get_settings()
    database = settings.routebook_db_path
    if settings.routebook_demo_mode and "routebook_db_path" not in settings.model_fields_set:
        database = database.with_name("routebook-demo.sqlite3")
    database.parent.mkdir(parents=True, exist_ok=True)
    return sqlite3.connect(database, timeout=8)


def encode(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


def initialize():
    with closing(connection()) as db, db:
        db.execute("CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, state TEXT NOT NULL)")
        db.execute(
            "CREATE TABLE IF NOT EXISTS planner_drafts "
            "(id TEXT PRIMARY KEY, state TEXT NOT NULL, expires_at INTEGER NOT NULL, project_id TEXT)"
        )
        db.execute("DELETE FROM planner_drafts WHERE expires_at <= ?", (int(time.time()),))
        if get_settings().routebook_demo_mode:
            seed = json.loads(SEED_PATH.read_text(encoding="utf-8"))
            db.executemany(
                "INSERT OR IGNORE INTO projects (id, state) VALUES (?, ?)",
                [(project["id"], encode(project)) for project in seed],
            )


def projects() -> list[dict]:
    with closing(connection()) as db:
        rows = (json.loads(row[0]) for row in db.execute("SELECT state FROM projects ORDER BY rowid"))
        return [project for project in rows if get_settings().routebook_demo_mode or not project["demo"]]


def get(db, project_id: str) -> dict:
    row = db.execute("SELECT state FROM projects WHERE id = ?", (project_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "没有找到此项目。")
    state = json.loads(row[0])
    if state["demo"] and not get_settings().routebook_demo_mode:
        raise HTTPException(404, "没有找到此项目。")
    return state


def read(project_id: str) -> dict:
    with closing(connection()) as db:
        return get(db, project_id)


def create(state: dict):
    with closing(connection()) as db, db:
        db.execute("INSERT INTO projects (id, state) VALUES (?, ?)", (state["id"], encode(state)))


def create_draft(state: dict) -> str:
    draft = uuid4().hex
    now = int(time.time())
    with closing(connection()) as db, db:
        db.execute("DELETE FROM planner_drafts WHERE expires_at <= ?", (now,))
        db.execute(
            "INSERT INTO planner_drafts (id, state, expires_at) VALUES (?, ?, ?)",
            (draft, encode(state), now + 86_400),
        )
    return draft


def get_draft(db, draft_id: str):
    row = db.execute(
        "SELECT state, project_id FROM planner_drafts WHERE id = ? AND expires_at > ?",
        (draft_id, int(time.time())),
    ).fetchone()
    if row is None:
        raise HTTPException(404, "这份路线草稿已过期，请重新规划。")
    return row


def read_draft(draft_id: str) -> dict:
    with closing(connection()) as db:
        return json.loads(get_draft(db, draft_id)[0])


def update_draft_conditions(draft_id: str, route_id: str, data: dict):
    with closing(connection()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = get_draft(db, draft_id)
        if row[1]:
            raise HTTPException(409, "草稿已保存，请在运营台刷新监测。")
        state = json.loads(row[0])
        get_route(state, route_id)["versions"][-1]["conditions"] = data
        db.execute("UPDATE planner_drafts SET state = ? WHERE id = ?", (encode(state), draft_id))


def save_draft(draft_id: str) -> dict:
    with closing(connection()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = get_draft(db, draft_id)
        if row[1]:
            return get(db, row[1])
        state = json.loads(row[0])
        db.execute("INSERT INTO projects (id, state) VALUES (?, ?)", (state["id"], row[0]))
        db.execute("UPDATE planner_drafts SET project_id = ? WHERE id = ?", (state["id"], draft_id))
        return state


@contextmanager
def change(project_id: str):
    with closing(connection()) as db, db:
        db.execute("BEGIN IMMEDIATE")
        state = get(db, project_id)
        yield state
        db.execute("UPDATE projects SET state = ? WHERE id = ?", (encode(state), project_id))


def get_route(state: dict, route_id: str) -> dict:
    for route in state["routes"]:
        if route["id"] == route_id:
            return route
    raise HTTPException(404, "没有找到此路线。")


def view(state: dict) -> dict:
    return {
        **state,
        "manuals": [
            {name: value for name, value in manual.items() if name != "sections"}
            for manual in state["manuals"]
        ],
    }

"""Structured trip extraction and standalone public search."""

import json
import logging
from dataclasses import dataclass, field
from http.client import HTTPException
from ssl import SSLCertVerificationError
from time import monotonic
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request

from pydantic import ValidationError

from .amap import https_opener
from .config import get_settings
from .planner_models import TripIntent

logger = logging.getLogger(__name__)


class ProviderError(Exception):
    pass


@dataclass(frozen=True)
class Provider:
    name: str
    base: str
    model: str
    key: str = field(repr=False)

    def post(self, path: str, body: dict, timeout: int) -> dict:
        req = Request(
            self.base + path,
            data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
            headers={"Authorization": "Bearer " + self.key, "Content-Type": "application/json"},
            method="POST",
        )
        started = monotonic()
        try:
            with https_opener().open(req, timeout=timeout) as reply:
                data = json.loads(reply.read(6_000_000))
        except HTTPError as error:
            logger.warning("%s %s returned HTTP %d", self.name, path, error.code)
            raise ProviderError(f"{self.name} 请求返回 {error.code}，请检查 Key、模型或搜索权限。") from None
        except (OSError, HTTPException, ValueError) as error:
            reason = error.reason if isinstance(error, URLError) else error
            logger.warning(
                "%s %s failed after %.1fs (%s)", self.name, path, monotonic() - started, type(reason).__name__,
            )
            if isinstance(reason, TimeoutError):
                message = "响应超时。可以只提交与路线相关的章节，或稍后再试。"
            elif isinstance(reason, SSLCertVerificationError):
                message = "连接时 HTTPS 证书校验失败，请检查系统证书。"
            elif isinstance(reason, ValueError):
                message = "请求或响应格式无法识别，请稍后再试。"
            else:
                message = "网络连接失败，请检查网络后重试。"
            raise ProviderError(f"{self.name} {message}") from None
        if not isinstance(data, dict):
            raise ProviderError(f"{self.name} 返回了无法识别的响应。")
        return data

    def draft(self, system: str, payload: dict) -> TripIntent:
        body = {
            "model": self.model,
            "response_format": {"type": "json_object"},
            "max_tokens": 8500,
            "messages": [
                {"role": "system", "content": system + "\n返回以下结构的 JSON 对象：\n"
                 + json.dumps(TripIntent.model_json_schema(), ensure_ascii=False)},
                {"role": "user", "content": json.dumps(payload, ensure_ascii=False)},
            ],
        }
        if self.name == "DeepSeek":
            body["thinking"] = {"type": "disabled"}
        elif self.name == "Kimi" and self.model == "kimi-k3":
            body["reasoning_effort"] = "low"
        parsed = self.post("/chat/completions", body, 60)
        try:
            choice = parsed["choices"][0]
            if choice["finish_reason"] == "length":
                raise ValueError
            return TripIntent.model_validate_json(choice["message"]["content"])
        except (KeyError, IndexError, TypeError, ValueError, ValidationError):
            raise ProviderError("模型没有返回完整的路线条件。可以缩短文档，或在对话里补充起终点。") from None

    def search(self, query: str) -> list[dict]:
        if self.name == "DeepSeek":
            rows = self.post("/v1/tools/search", {"query": query[:128], "count": 4}, 16).get("results")
        else:
            rows = self.post("/tools/search", {"text_query": query, "limit": 4, "timeout_seconds": 12}, 16).get("search_results")
        if not isinstance(rows, list):
            raise ProviderError(f"{self.name} 搜索返回了无法识别的响应。")
        hits = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            url = row.get("url")
            title = row.get("title")
            if not isinstance(url, str) or not isinstance(title, str) or not title.strip() or len(url) > 1800:
                continue
            try:
                address = urlsplit(url)
                if not address.hostname or address.scheme not in ("http", "https") or address.username or address.password:
                    continue
            except ValueError:
                continue
            hits.append({
                "title": title[:160], "url": url, "date": str(row.get("date") or "")[:24],
                "snippet": str(row.get("snippet") or "")[:420], "query": query,
            })
        return hits


def configured_provider() -> Provider | None:
    settings = get_settings()
    deepseek_key = settings.deepseek_api_key.get_secret_value().strip()
    if deepseek_key:
        return Provider("DeepSeek", "https://api.deepseek.com", settings.deepseek_model.strip() or "deepseek-flash", deepseek_key)
    kimi_key = settings.kimi_api_key.get_secret_value().strip()
    if not kimi_key:
        return None
    base = settings.kimi_base_url.strip().rstrip("/")
    try:
        addr = urlsplit(base)
        if addr.scheme == "https" and addr.hostname and not any((addr.username, addr.password, addr.query, addr.fragment)):
            return Provider("Kimi", base, settings.kimi_model.strip() or "kimi-k3", kimi_key)
    except ValueError:
        pass
    raise ProviderError("KIMI_BASE_URL 需要填写模型服务的 HTTPS API 地址。")

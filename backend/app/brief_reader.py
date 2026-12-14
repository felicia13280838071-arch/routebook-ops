"""Read planning briefs in memory. Keep the uploaded file out of project storage."""

import base64
import binascii
from io import BytesIO
from pathlib import PurePath
from xml.etree import ElementTree
from zipfile import ZipFile

from .planner_models import Attachment, MAX_DOCUMENT_CHARS, MAX_FILE_BYTES, MAX_FILE_MB

WORD_NS = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class BriefError(Exception):
    pass


def read_docx(data: bytes) -> str:
    with ZipFile(BytesIO(data)) as archive:
        part = archive.getinfo("word/document.xml")
        if part.file_size > 6 * 1024 * 1024:
            raise BriefError("Word 正文过大，请只保留与路线相关的章节。")
        body = archive.read(part)
    if b"<!DOCTYPE" in body.upper() or b"<!ENTITY" in body.upper():
        raise BriefError("无法读取这个 Word 文件，请另存为普通 DOCX 再上传。")
    root = ElementTree.fromstring(body)
    return "\n".join(
        "".join(node.text or "" for node in paragraph.iter(WORD_NS + "t"))
        for paragraph in root.iter(WORD_NS + "p")
    )


def read_pdf(data: bytes) -> str:
    try:
        from pypdf import PdfReader
    except ImportError:
        raise BriefError("PDF 读取组件未安装。请安装项目依赖，或将正文粘贴到对话框。") from None
    reader = PdfReader(BytesIO(data))
    if reader.is_encrypted:
        raise BriefError("请上传已解密的 PDF，或粘贴相关章节。")
    if len(reader.pages) > 60:
        raise BriefError("PDF 超过 60 页，请截取与路线相关的页面后上传。")
    pages = []
    size = 0
    for page in reader.pages:
        text = (page.extract_text() or "").strip()
        size += len(text)
        if size > MAX_DOCUMENT_CHARS:
            raise BriefError("PDF 正文过长，请拆分后上传。")
        pages.append(text)
    return "\n\n".join(pages)


def extract(attachment: Attachment) -> str:
    extension = PurePath(attachment.name).suffix.lower()
    readers = {".docx": read_docx, ".pdf": read_pdf}
    if extension not in readers:
        raise BriefError("请上传 Word（.docx）或 PDF 文档。")
    try:
        data = base64.b64decode(attachment.data, validate=True)
    except (ValueError, binascii.Error):
        raise BriefError("附件内容不完整，请重新选择文件。") from None
    if len(data) > MAX_FILE_BYTES:
        raise BriefError(f"单个附件请控制在 {MAX_FILE_MB} MB 以内。")
    try:
        text = readers[extension](data).strip()
    except BriefError:
        raise
    except Exception:
        raise BriefError("无法读取文件，请确认格式，或将正文粘贴到对话框。") from None
    if not text or not any(char.isalnum() for char in text) or "\x00" in text:
        raise BriefError("未读取到正文。扫描件请先转成可复制的文字，或直接粘贴需求。")
    if len(text) > MAX_DOCUMENT_CHARS:
        raise BriefError("文档正文超过 8 万字，请只保留与路线相关的章节。")
    return text

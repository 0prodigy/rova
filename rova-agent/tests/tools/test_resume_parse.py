"""
tests/tools/test_resume_parse.py — T-CODER-01 resume_parse tool tests.

Coverage:
  1. _run raises NotImplementedError (async-only convention).
  2. PDF extraction: raw_text contains a known sentinel string.
  3. DOCX extraction: raw_text contains a known sentinel string.
  4. LLM-coerced output: mocked llm_chat → expected {name, email, skills, work} shape.
  5. Encrypted PDF returns {ok: False, error: "encrypted"} (no raise).
  6. Missing file returns {ok: False, error: "file_not_found"}.
  7. Empty file returns {ok: False, error: "empty_file"}.
  8. LLM returns malformed JSON: regex-extracts the embedded object.
  9. LLM returns total junk: tool falls back to raw_text only.

Fixtures are built programmatically (no committed binary blobs):
  - sample.pdf via pypdf
  - sample.docx via python-docx
  - encrypted.pdf via pypdf encryption with a non-empty owner password
"""

from __future__ import annotations

import io
import json
from pathlib import Path

import pytest

from rova_agent.tools.registry.resume_parse import Tool, _try_parse_json

PDF_SENTINEL = "Jane Smith - Software Engineer"
DOCX_SENTINEL = "John Doe - Staff Engineer"


# ── Fixture builders ─────────────────────────────────────────────────────────


@pytest.fixture(scope="session")
def fixtures_dir() -> Path:
    p = Path(__file__).parent.parent / "fixtures" / "resume_parse"
    p.mkdir(parents=True, exist_ok=True)
    return p


@pytest.fixture(scope="session")
def sample_pdf(fixtures_dir: Path) -> Path:
    """Build a tiny PDF containing PDF_SENTINEL using pypdf."""
    from pypdf import PdfReader, PdfWriter
    from pypdf.generic import (
        ArrayObject,
        ContentStream,
        DecodedStreamObject,
        DictionaryObject,
        FloatObject,
        NameObject,
        NumberObject,
    )

    out = fixtures_dir / "sample.pdf"

    # pypdf doesn't ship a high-level "create PDF from text" helper. Build a
    # minimal page using a reportlab-style raw content stream. To avoid a new
    # dep, we use a pre-built tiny PDF and inject our sentinel via a bytes
    # template — simplest for fixtures.
    text = (
        f"{PDF_SENTINEL}\n"
        "jane@example.com\n"
        "Skills: Python, Kubernetes\n"
        "Acme Corp - SWE - 2021-06 to present\n"
    )
    pdf_bytes = _build_tiny_pdf(text)
    out.write_bytes(pdf_bytes)
    # Verify pypdf can read it back
    reader = PdfReader(str(out))
    extracted = "".join((p.extract_text() or "") for p in reader.pages)
    assert PDF_SENTINEL in extracted, f"fixture PDF missing sentinel; got: {extracted!r}"
    return out


@pytest.fixture(scope="session")
def sample_docx(fixtures_dir: Path) -> Path:
    """Build a tiny DOCX containing DOCX_SENTINEL using python-docx."""
    from docx import Document

    out = fixtures_dir / "sample.docx"

    doc = Document()
    doc.add_heading(DOCX_SENTINEL, level=1)
    doc.add_paragraph("john@example.com")
    doc.add_paragraph("Skills: Go, Rust, PostgreSQL")
    doc.add_paragraph("Bigco - Staff SWE - 2019-04 to 2024-09")
    doc.save(str(out))
    return out


@pytest.fixture(scope="session")
def encrypted_pdf(fixtures_dir: Path, sample_pdf: Path) -> Path:
    """Build an encrypted version of sample.pdf with a non-empty password."""
    from pypdf import PdfReader, PdfWriter

    out = fixtures_dir / "encrypted.pdf"

    reader = PdfReader(str(sample_pdf))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(user_password="s3cret", owner_password="s3cret-owner")
    with open(out, "wb") as f:
        writer.write(f)
    return out


@pytest.fixture(scope="session")
def empty_file(fixtures_dir: Path) -> Path:
    out = fixtures_dir / "empty.pdf"
    out.write_bytes(b"")
    return out


# ── Tiny PDF builder (no extra deps) ─────────────────────────────────────────


def _build_tiny_pdf(text: str) -> bytes:
    """
    Construct a minimal valid single-page PDF (Helvetica, 12pt) containing ``text``.
    Each newline in ``text`` becomes a separate text-show line.
    Output is parseable by pypdf's text extractor.
    """
    # Build the content stream
    lines = text.split("\n")
    content_lines: list[str] = ["BT", "/F1 12 Tf", "1 0 0 1 72 720 Tm", "14 TL"]
    for i, line in enumerate(lines):
        # Escape parens and backslashes for PDF literal strings
        escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        if i == 0:
            content_lines.append(f"({escaped}) Tj")
        else:
            content_lines.append("T*")
            content_lines.append(f"({escaped}) Tj")
    content_lines.append("ET")
    content_stream = "\n".join(content_lines).encode("latin-1")

    # Assemble PDF objects
    objects: list[bytes] = []

    def add(obj_bytes: bytes) -> int:
        objects.append(obj_bytes)
        return len(objects)

    catalog_idx = add(b"<< /Type /Catalog /Pages 2 0 R >>")
    pages_idx = add(b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>")
    page_idx = add(
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] "
        b"/Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>"
    )
    contents_idx = add(
        b"<< /Length "
        + str(len(content_stream)).encode("ascii")
        + b" >>\nstream\n"
        + content_stream
        + b"\nendstream"
    )
    font_idx = add(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")

    assert (catalog_idx, pages_idx, page_idx, contents_idx, font_idx) == (1, 2, 3, 4, 5)

    # Build byte output with xref
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{i} 0 obj\n".encode("ascii"))
        out.write(obj)
        out.write(b"\nendobj\n")

    xref_offset = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("ascii"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets:
        out.write(f"{off:010d} 00000 n \n".encode("ascii"))
    out.write(b"trailer\n")
    out.write(f"<< /Size {len(objects) + 1} /Root 1 0 R >>\n".encode("ascii"))
    out.write(b"startxref\n")
    out.write(f"{xref_offset}\n".encode("ascii"))
    out.write(b"%%EOF")
    return out.getvalue()


# ── Tests ────────────────────────────────────────────────────────────────────


def test_run_sync_raises_not_implemented():
    tool = Tool()
    with pytest.raises(NotImplementedError, match="async-only"):
        tool._run(file_path="/tmp/anything.pdf")


def test_tool_metadata():
    tool = Tool()
    assert tool.name == "resume_parse"
    # Description must be a single line (no newlines) and ≤ 200 chars
    assert "\n" not in tool.description
    assert len(tool.description) <= 200


@pytest.mark.asyncio
async def test_pdf_raw_text_contains_sentinel(sample_pdf, monkeypatch):
    # Stub LLM so this test stays focused on extraction
    async def fake_llm_chat(**kwargs):
        return "{}"

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(sample_pdf))
    assert out["ok"] is True
    assert PDF_SENTINEL in out["raw_text"]
    assert out["schema_version"] == "v1"


@pytest.mark.asyncio
async def test_docx_raw_text_contains_sentinel(sample_docx, monkeypatch):
    async def fake_llm_chat(**kwargs):
        return "{}"

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(sample_docx))
    assert out["ok"] is True
    assert DOCX_SENTINEL in out["raw_text"]


@pytest.mark.asyncio
async def test_llm_coerces_to_structured_shape(sample_pdf, monkeypatch):
    canned = {
        "name": "Jane Smith",
        "email": "jane@example.com",
        "phone": None,
        "links": [],
        "summary": "Software engineer.",
        "skills": ["python", "kubernetes"],
        "work": [
            {
                "company": "Acme Corp",
                "title": "SWE",
                "start": "2021-06",
                "end": "present",
                "bullets": ["Shipped X"],
            }
        ],
        "education": [],
    }

    async def fake_llm_chat(**kwargs):
        # Verify the role used is rova-classify (per ticket spec)
        assert kwargs.get("role") == "rova-classify"
        return json.dumps(canned)

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(sample_pdf))

    assert out["ok"] is True
    assert out["name"] == "Jane Smith"
    assert out["email"] == "jane@example.com"
    assert out["skills"] == ["python", "kubernetes"]
    assert out["work"][0]["company"] == "Acme Corp"
    assert out["work"][0]["end"] == "present"
    # raw_text is always preserved
    assert PDF_SENTINEL in out["raw_text"]


@pytest.mark.asyncio
async def test_encrypted_pdf_returns_structured_error(encrypted_pdf, monkeypatch):
    async def fake_llm_chat(**kwargs):
        pytest.fail("LLM should not be called when extraction fails")

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(encrypted_pdf))
    assert out["ok"] is False
    assert out["error"] == "encrypted"


@pytest.mark.asyncio
async def test_missing_file_returns_structured_error(monkeypatch):
    async def fake_llm_chat(**kwargs):
        pytest.fail("LLM should not be called for missing file")

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path="/tmp/this-does-not-exist-zzz-1234.pdf")
    assert out["ok"] is False
    assert out["error"] == "file_not_found"


@pytest.mark.asyncio
async def test_empty_file_returns_structured_error(empty_file, monkeypatch):
    async def fake_llm_chat(**kwargs):
        pytest.fail("LLM should not be called for empty file")

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(empty_file))
    assert out["ok"] is False
    assert out["error"] == "empty_file"


@pytest.mark.asyncio
async def test_llm_malformed_json_regex_extract(sample_pdf, monkeypatch):
    """LLM returned prose + an embedded JSON object; regex extraction recovers it."""
    embedded = {"name": "Recovered", "email": None, "skills": ["ocaml"]}
    junk = (
        "Sure! Here's the structured result you asked for:\n"
        f"{json.dumps(embedded)}\n"
        "Let me know if you need more details."
    )

    async def fake_llm_chat(**kwargs):
        return junk

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(sample_pdf))
    assert out["ok"] is True
    assert out["name"] == "Recovered"
    assert out["skills"] == ["ocaml"]


@pytest.mark.asyncio
async def test_llm_total_junk_falls_back_to_raw_text(sample_pdf, monkeypatch):
    async def fake_llm_chat(**kwargs):
        return "totally not json at all <html></html>"

    monkeypatch.setattr("rova_agent.llm.llm_chat", fake_llm_chat)

    tool = Tool()
    out = await tool._arun(file_path=str(sample_pdf))
    # Per spec: malformed-and-unrecoverable → return raw_text only
    assert out["ok"] is True
    assert "raw_text" in out
    assert PDF_SENTINEL in out["raw_text"]
    # Structured fields absent (no name/skills key present beyond raw)
    assert "name" not in out


def test_try_parse_json_unit_cases():
    # Plain JSON
    assert _try_parse_json('{"a": 1}') == {"a": 1}
    # Code-fenced
    assert _try_parse_json('```json\n{"a": 2}\n```') == {"a": 2}
    # Embedded
    assert _try_parse_json('foo {"a": 3} bar')["a"] == 3
    # Junk
    assert _try_parse_json("nope") is None
    # Empty
    assert _try_parse_json("") is None

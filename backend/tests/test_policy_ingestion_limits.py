# backend/tests/test_policy_ingestion_limits.py

"""Phase 7: limits on what an uploaded policy document may contain."""

import zipfile

import pytest
from docx import Document
from reportlab.pdfgen import canvas

from ai import policy_ingestion
from ai.policy_ingestion import DocumentParsingError, extract_paragraphs


def make_docx(path, paragraphs):
    document = Document()
    for text in paragraphs:
        document.add_paragraph(text)
    document.save(str(path))
    return str(path)


def make_pdf(path, pages):
    pdf = canvas.Canvas(str(path))
    for number in range(pages):
        pdf.drawString(72, 720, f"Page {number + 1} of the test policy.")
        pdf.showPage()
    pdf.save()
    return str(path)


def test_a_normal_document_is_unaffected(tmp_path):
    path = make_docx(tmp_path / "ok.docx", ["First rule.", "Second rule.", "Third rule."])

    assert len(extract_paragraphs(path).paragraphs) == 3


def test_too_many_paragraphs_are_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(policy_ingestion, "MAX_PARAGRAPHS", 3)
    path = make_docx(tmp_path / "long.docx", [f"Rule {n}." for n in range(5)])

    with pytest.raises(DocumentParsingError, match="paragraphs"):
        extract_paragraphs(path)


def test_an_over_long_paragraph_is_cut_to_the_limit(tmp_path, monkeypatch):
    monkeypatch.setattr(policy_ingestion, "MAX_PARAGRAPH_CHARS", 10)
    path = make_docx(tmp_path / "wide.docx", ["a" * 50])

    assert extract_paragraphs(path).paragraphs == ["a" * 10]


def test_a_docx_that_would_unpack_into_something_huge_is_refused_before_parsing(tmp_path, monkeypatch):
    monkeypatch.setattr(policy_ingestion, "MAX_DOCX_UNCOMPRESSED_BYTES", 1_000_000)
    path = tmp_path / "bomb.docx"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("word/document.xml", b"0" * 2_000_000)   # tiny on disk, 2 MB unpacked

    with pytest.raises(DocumentParsingError, match="limit"):
        extract_paragraphs(str(path))


def test_a_docx_with_too_many_parts_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(policy_ingestion, "MAX_DOCX_ENTRIES", 3)
    path = tmp_path / "many.docx"
    with zipfile.ZipFile(path, "w") as archive:
        for number in range(5):
            archive.writestr(f"part{number}.xml", b"x")

    with pytest.raises(DocumentParsingError, match="limit"):
        extract_paragraphs(str(path))


def test_a_pdf_with_too_many_pages_is_refused(tmp_path, monkeypatch):
    monkeypatch.setattr(policy_ingestion, "MAX_PDF_PAGES", 1)

    assert extract_paragraphs(make_pdf(tmp_path / "one.pdf", 1)).paragraphs
    with pytest.raises(DocumentParsingError, match="pages"):
        extract_paragraphs(make_pdf(tmp_path / "two.pdf", 2))
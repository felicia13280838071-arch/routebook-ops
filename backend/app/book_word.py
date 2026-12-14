"""Native, editable OOXML. Only embedded data from the book is rendered."""
from base64 import b64decode
from io import BytesIO
import re

from docx import Document
from docx.enum.table import WD_CELL_VERTICAL_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Mm, Pt, RGBColor

INK = "182F35"
TEAL = "07695E"
SLATE = "48616B"
WIDTH = 174


def node(parent, tag, **attrs):
    el = OxmlElement("w:" + tag)
    for key, value in attrs.items():
        el.set(qn("w:"+key), str(value))
    parent.append(el)
    return el


def run(p, text, size=11, bold=False, color=INK):
    r = p.add_run(re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]", "", text))
    r.font.name = "Arial"
    r._element.rPr.rFonts.set(qn("w:eastAsia"), "Heiti SC")
    r.font.size = Pt(size)
    r.bold = bold
    r.font.color.rgb = RGBColor.from_string(color)
    return r


def spacing(p, before=0, after=0, line=1.18):
    fmt = p.paragraph_format
    fmt.space_before, fmt.space_after = Pt(before), Pt(after)
    fmt.line_spacing = line if line == 1.0 else Pt(14 if line==1.12 else 16)
    fmt.widow_control = True
    return p


def table(doc, widths, borders):
    t = doc.add_table(rows=0, cols=len(widths))
    t.autofit = False
    for col, width in zip(t.columns, widths):
        col.width = Mm(WIDTH * width / 100)
    props = t._tbl.tblPr
    if borders:
        edges = node(props, "tblBorders")
        for direction in ("top","bottom","left","right","insideH","insideV"):
            node(edges, direction, val="single", sz=4, color="D7E0E2")
    padding = node(props,"tblCellMar")
    for direction in ("top", "bottom", "left", "right"):
        node(padding, direction, w=72 if direction in ("top","bottom") else 100, type="dxa")
    return t


def draw_grid(doc, block):
    t = table(doc, block["widths"], True)
    for i, values in enumerate(block["rows"]):
        row = t.add_row()
        attrs = row._tr.get_or_add_trPr()
        node(attrs, "cantSplit")
        if i == 0:
            node(attrs, "tblHeader")
        for j, (cell, value) in enumerate(zip(row.cells, values)):
            cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
            if not i or not j:
                node(cell._tc.get_or_add_tcPr(), "shd", fill="E6F1EE" if not i else "F4F7F7")
            p = spacing(cell.paragraphs[0],line=1.12)
            p.paragraph_format.keep_with_next = i==0
            run(p, value, 9.5, not i or not j, TEAL if not i else INK)


def draw_images(doc, items):
    t = table(doc, [100/len(items)] * len(items), False)
    row = t.add_row()
    node(row._tr.get_or_add_trPr(),"cantSplit")
    for item, cell in zip(items, row.cells):
        p = spacing(cell.paragraphs[0],line=1.0)
        p.alignment = WD_ALIGN_PARAGRAPH.CENTER
        if item["image"]:
            raw = b64decode(item["image"].split(",",1)[1])
            picture = p.add_run().add_picture(BytesIO(raw), width=Mm(82 if len(items)>1 else 136))
            if picture.height > Mm(75):
                picture.width = round(picture.width * Mm(75) / picture.height)
                picture.height = Mm(75)
            picture._inline.docPr.set("descr",item["caption"])
        caption = spacing(cell.add_paragraph(), 4, 1)
        caption.alignment = WD_ALIGN_PARAGRAPH.CENTER
        run(caption,item["caption"],9,True,TEAL)
        if item.get("source"):
            run(caption,"\n"+item["source"],8,False,SLATE)


def render(book):
    doc = Document()
    doc.core_properties.author = "Routebook Ops"
    doc.core_properties.title = book["title"]
    section = doc.sections[0]
    section.page_width, section.page_height = Mm(210), Mm(297)
    section.left_margin = section.right_margin = Mm(18)
    section.top_margin, section.bottom_margin, section.footer_distance = Mm(17), Mm(18), Mm(9)
    footer = spacing(section.footer.paragraphs[0])
    run(footer,"ROUTEBOOK   /   " + book["stamp"].split("    /")[0],8,False,SLATE)
    node(footer.add_run()._r, "ptab", alignment="right", relativeTo="margin", leader="none")
    node(footer._p,"fldSimple",instr="PAGE")
    title = spacing(doc.add_paragraph(style="Title"),after=4)
    title.paragraph_format.line_spacing = Pt(34)
    run(title,book["title"],24,True)
    run(spacing(doc.add_paragraph(),after=4),book["stamp"],9,False,SLATE)
    for sec in book["sections"]:
        title = spacing(doc.add_paragraph(style="Heading 1"),before=10,after=6)
        title.paragraph_format.line_spacing = Pt(23)
        title.paragraph_format.page_break_before = sec.get("page",False)
        run(title,sec["heading"],16,True,TEAL)
        for b in sec["blocks"]:
            kind = b["kind"]
            if kind == "table":
                draw_grid(doc,b)
            elif kind == "pictures":
                draw_images(doc,b["items"])
            elif kind == "sub":
                heading = spacing(doc.add_paragraph(style="Heading 2"),before=9,after=4)
                heading.paragraph_format.line_spacing = Pt(18)
                run(heading,b["text"],12,True)
            else:
                p = spacing(doc.add_paragraph(),before=4,after=3)
                if kind == "lead":
                    run(p,b["text"],11.5,True,TEAL)
                elif kind == "note":
                    run(p,b["text"],9,False,SLATE)
                else:
                    run(p,b["text"],10.5)
    result = BytesIO()
    doc.save(result)
    return result.getvalue()

"""Read a bounded, single-sheet XLSX data table from stdin using Python 3.9+."""
import io
import json
import math
import re
import sys
import zipfile
from xml.etree import ElementTree as ET

LIMIT = 4 * 1024 * 1024
NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def read_part(archive, name):
    info = archive.getinfo(name)
    if info.file_size > LIMIT or info.flag_bits & 1:
        raise ValueError("oversized or encrypted workbook part")
    with archive.open(info) as part:
        data = part.read(LIMIT + 1)
    if len(data) > LIMIT or b"<!" in data or b"\x00" in data:
        raise ValueError("expected plain, bounded UTF-8 spreadsheet XML")
    return ET.fromstring(data.decode("utf-8-sig"))


def text_runs(node):
    # Phonetic runs (rPh) contain pronunciation hints, not displayed values.
    return "".join((item.text or "") if item.tag == NS + "t" else
                   (item.findtext(NS + "t") or "") for item in node
                   if item.tag in (NS + "t", NS + "r"))


def table(archive):
    entries = archive.infolist()
    names = {item.filename for item in entries}
    if len(entries) > 256 or len(names) != len(entries):
        raise ValueError("unexpected ZIP directory")
    if any(name.lower().endswith("vbaproject.bin") for name in names):
        raise ValueError("macros are unsupported")
    workbook = read_part(archive, "xl/workbook.xml")
    sheets = workbook.findall(NS + "sheets/" + NS + "sheet")
    if len(sheets) != 1 or sheets[0].get("state", "visible") != "visible":
        raise ValueError("expected one visible worksheet")
    key = sheets[0].attrib[REL]
    links = read_part(archive, "xl/_rels/workbook.xml.rels")
    targets = [el.attrib["Target"] for el in links if el.get("Id") == key
               and el.get("TargetMode", "Internal") == "Internal"]
    if len(targets) != 1 or not re.fullmatch(r"(?:/xl/)?worksheets/sheet[0-9]+\.xml", targets[0]):
        raise ValueError("unsupported worksheet relationship")
    name = targets[0][1:] if targets[0].startswith("/") else "xl/" + targets[0]
    strings = []
    if "xl/sharedStrings.xml" in names:
        strings = [text_runs(n) for n in read_part(archive, "xl/sharedStrings.xml").findall(NS + "si")]
    sheet = read_part(archive, name)
    if sheet.find(".//" + NS + "f") is not None or sheet.find(NS + "mergeCells") is not None:
        raise ValueError("use values only, without formulas or merged cells")
    if any(col.get("hidden") in ("1", "true") for col in sheet.findall(NS + "cols/" + NS + "col")):
        raise ValueError("unhide worksheet columns before import")
    rows = []
    header = None
    total = 0
    previous = 0
    for row in sheet.findall(NS + "sheetData/" + NS + "row"):
        number = int(row.attrib["r"])
        if number <= previous or row.get("hidden") in ("1", "true"):
            raise ValueError("expected visible rows in ascending order")
        previous = number
        fields = {}
        for cell in row.findall(NS + "c"):
            match = re.fullmatch(r"([A-Z]{1,2})([1-9][0-9]{0,6})", cell.attrib["r"])
            if not match or int(match[2]) != number:
                raise ValueError("invalid cell reference")
            index = 0
            for ch in match[1]:
                index = 26 * index + ord(ch) - 64
            if index > 64 or index in fields:
                raise ValueError("duplicate or out-of-range cell")
            kind = cell.get("t", "n")
            raw = cell.findtext(NS + "v", "")
            if kind == "inlineStr":
                inline = cell.find(NS + "is")
                if inline is None:
                    raise ValueError("missing inline text")
                value = text_runs(inline)
            elif kind == "s" and raw.isdecimal():
                value = strings[int(raw)]
            elif kind == "n":
                value = float(raw) if raw else ""
                if raw and not math.isfinite(value):
                    raise ValueError("invalid numeric cell")
            else:
                raise ValueError("only text and numeric cells are supported")
            if isinstance(value, str) and len(value) > 2048:
                raise ValueError("cell too large")
            total += len(str(value))
            if total > LIMIT:
                raise ValueError("table too large")
            fields[index] = value
        if not any(str(v).strip() for v in fields.values()):
            continue
        if header is None:
            header = {i: str(v).strip() for i, v in fields.items()}
            if len(set(header.values())) != len(header) or "kind" not in header.values() or "" in header.values():
                raise ValueError("expected unique headers including kind")
        else:
            if len(rows) >= 10000 or fields.keys() - header.keys():
                raise ValueError("unexpected cell or row limit exceeded")
            rows.append({header[i]: v for i, v in fields.items()})
    return rows


def main():
    data = sys.stdin.buffer.read(LIMIT + 1)
    if len(data) > LIMIT:
        raise ValueError("workbook exceeds 4 MiB")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        result = json.dumps(table(archive), ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(result) > LIMIT:
        raise ValueError("decoded table exceeds 4 MiB")
    sys.stdout.buffer.write(result)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit("Invalid Excel table. " + str(error)[:160])

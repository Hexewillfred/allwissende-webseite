#!/usr/bin/env python3
"""Erzeugt data/search-index.json für die globale Kopfzeilen-Suche.

Nur Python-3-Standardbibliothek. Aufruf (von überall möglich):
    python3 scripts/build-search-index.py [--verbose] [neue-seite.html ...]

Indexiert alle in Git getrackten *.html im Repo-Root sowie explizit übergebene
neue Seiten. Ungetrackte Seiten paralleler Arbeiten bleiben dadurch außen vor.

Indexformat (kompakt):
  {"version": 1, "pages": [
     {"url": "afrika-wahrzeichen.html",
      "title": "Wahrzeichen und Naturwunder",
      "section": "Geografie",
      "topic": "Afrika",            # optional
      "chapter": "Kapitel 5",       # optional
      "alt": "...",                 # optional: <title>-Text, falls abweichend
      "headings": [["Überschrift", "anker-id"], ["Ohne Anker", ""], ...],
      "text": "kompakter Volltextauszug"}]}
"""
import glob
import html
import json
import os
import re
import subprocess
import sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "search-index.json")

MAX_BYTES = 440 * 1024
MIN_BYTES = 150 * 1024

SKIP_TAGS = {"script", "style", "noscript", "svg", "template", "head", "footer", "button", "select", "textarea"}
SKIP_CLASSES = {
    "topbar", "site-header", "breadcrumb", "jump-nav", "chapter-pager", "sources",
    "footer", "site-footer", "geo-landmark-credit", "geo-globe-controls",
    "geo-globe-search", "geo-globe-continents", "geo-globe-suggest", "site-search",
}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
BLOCK = {"p", "div", "section", "article", "li", "ul", "ol", "h1", "h2", "h3", "h4", "h5", "h6",
         "tr", "table", "figure", "figcaption", "dl", "blockquote",
         "header", "main", "aside", "nav", "br", "hr", "details", "summary"}
CELL = {"td", "th", "dt", "dd"}
CARD_CLASSES = {"geo-landmark-card", "pir-steckbrief", "profile-card", "geo-steckbrief", "steckbrief"}


def classes(attrs):
    for k, v in attrs:
        if k == "class" and v:
            return set(v.split())
    return set()


def attr(attrs, name):
    for k, v in attrs:
        if k == name:
            return v
    return None


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.title_parts = []
        self.in_title = False
        self.h1 = []
        self.in_h1 = 0
        self.breadcrumb = []
        self.breadcrumb_depth = 0
        self.breadcrumb_links = []
        self.active_nav = None
        self.headings = []
        self.cur_heading = None
        self.pending_quellen = None
        self.cur_card = None
        self.text = []
        self.skip_depth = 0
        self.in_sources = False
        self.body_class = ""

    def _skipped(self):
        return self.skip_depth > 0 or self.in_sources

    def handle_starttag(self, tag, attrs):
        if tag in VOID:
            if tag in BLOCK and not self._skipped():
                self.text.append("\n")
            return
        if tag == "title":
            self.in_title = True
        if tag == "body":
            self.body_class = attr(attrs, "class") or ""
        cls = classes(attrs)
        el_id = attr(attrs, "id")

        is_breadcrumb = "breadcrumb" in cls
        skip_here = tag in SKIP_TAGS or bool(cls & SKIP_CLASSES) or el_id == "quellen"
        if tag == "nav" and not is_breadcrumb:
            skip_here = True

        self.stack.append({"tag": tag, "skip": skip_here, "bc": is_breadcrumb, "card": bool(cls & CARD_CLASSES)})
        if skip_here:
            self.skip_depth += 1
        if is_breadcrumb:
            self.breadcrumb_depth += 1
        if self.breadcrumb_depth and tag == "a":
            href = attr(attrs, "href")
            if href:
                self.breadcrumb_links.append(href)

        if tag == "a" and "active" in cls:
            href = attr(attrs, "href") or ""
            if href in ("index.html", "geschichte.html", "geografie.html", "technik.html"):
                self.active_nav = href

        if tag in BLOCK and not self._skipped():
            self.text.append("\n")
        elif tag in CELL and not self._skipped():
            self.text.append(" · ")

        if tag == "h1":
            self.in_h1 += 1

        if cls & CARD_CLASSES:
            self.cur_card = el_id

        if tag in ("h2", "h3", "h4"):
            self.pending_quellen = []
            if tag in ("h2", "h3") and not self._skipped():
                self.cur_heading = {"text": [], "id": el_id, "level": tag}
                if tag == "h3" and self.cur_card and not el_id:
                    self.cur_heading["id"] = self.cur_card

    def handle_startendtag(self, tag, attrs):
        if tag in BLOCK and not self._skipped():
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        if tag == "title":
            self.in_title = False
        if tag in ("h2", "h3", "h4") and self.pending_quellen is not None:
            htxt = clean("".join(self.pending_quellen)).lower()
            self.pending_quellen = None
            if htxt.startswith("quellen") or htxt.startswith("literatur"):
                self.in_sources = True
        if tag in ("h2", "h3") and self.cur_heading is not None and self.cur_heading["level"] == tag:
            txt = clean("".join(self.cur_heading["text"]))
            if txt and not txt.lower().startswith("quellen"):
                self.headings.append({"text": txt, "id": self.cur_heading["id"] or ""})
            self.cur_heading = None
        if tag == "h1" and self.in_h1:
            self.in_h1 -= 1

        if tag in BLOCK and not self._skipped():
            self.text.append("\n")
        elif not self._skipped():
            self.text.append(" ")

        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i]["tag"] == tag:
                removed = self.stack[i:]
                del self.stack[i:]
                for el in removed:
                    if el["skip"]:
                        self.skip_depth -= 1
                    if el["bc"]:
                        self.breadcrumb_depth -= 1
                    if el["card"]:
                        self.cur_card = None
                break

    def handle_data(self, data):
        if self.in_title:
            self.title_parts.append(data)
            return
        if self.breadcrumb_depth:
            self.breadcrumb.append(data)
        if self.pending_quellen is not None:
            self.pending_quellen.append(data)
        if self._skipped():
            return
        if self.in_h1:
            self.h1.append(data)
        if self.cur_heading is not None:
            self.cur_heading["text"].append(data)
        self.text.append(data)


def clean(s):
    s = s.replace("\u00ad", "").replace("\u200b", "").replace("\xa0", " ")
    return re.sub(r"\s+", " ", s).strip()


URL_RE = re.compile(r"https?://\S+|www\.\S+")
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u2190-\u21FF]+")


def clean_lines(parts):
    raw = "".join(parts)
    lines = []
    seen = set()
    for line in raw.split("\n"):
        line = clean(URL_RE.sub(" ", line))
        line = clean(EMOJI_RE.sub(" ", line))
        line = re.sub(r"(\s*·\s*)+", " · ", line).strip(" ·")
        if not line or line in seen:
            continue
        seen.add(line)
        lines.append(line)
    return lines


def strip_suffix(t):
    t = clean(t)
    t = re.sub(r"\s*[·|–—-]\s*Allwissende Webseite\s*$", "", t)
    return t.strip()


def detect_section(fname, p):
    if fname == "index.html":
        return "Start"
    links = " ".join(p.breadcrumb_links)
    bc = clean(" ".join(p.breadcrumb))
    for key, name in (("geografie.html", "Geografie"), ("geschichte.html", "Geschichte"), ("technik.html", "Technik")):
        if key in links:
            return name
    for name in ("Geografie", "Geschichte", "Technik"):
        if re.search(r"\b" + name + r"\b", bc):
            return name
    nav = {"geschichte.html": "Geschichte", "geografie.html": "Geografie", "technik.html": "Technik", "index.html": "Start"}
    if p.active_nav in nav:
        return nav[p.active_nav]
    if fname.startswith("geo-") or "theme-geo" in p.body_class:
        return "Geografie"
    if fname == "technik.html":
        return "Technik"
    return "Geschichte"


def breadcrumb_parts(p):
    bc = clean(" ".join(p.breadcrumb))
    bc = bc.replace("←", "").replace("Zurück zu", "")
    parts = [x.strip() for x in re.split(r"\s*[›>]\s*|\s+·\s+", bc) if x.strip()]
    return [x for x in parts if x != "Start"]


def topic_chapter(fname, p, section, title):
    parts = breadcrumb_parts(p)
    if parts and parts[0] == section:
        parts = parts[1:]
    topic = ""
    chapter = ""
    if len(parts) >= 2:
        topic = parts[0]
        chapter = parts[-1]
    elif len(parts) == 1:
        topic = parts[0]
    t = clean(" ".join(p.title_parts))
    m = re.match(r"Kapitel\s+(\d+)", t)
    if m:
        num = "Kapitel " + m.group(1)
        if chapter and not chapter.startswith("Kapitel"):
            chapter = num + ": " + chapter
        elif not chapter:
            chapter = num
        if not topic:
            segs = [s.strip() for s in re.split(r"\s+[–—-]\s+|\s+·\s+", strip_suffix(t))]
            if len(segs) >= 3:
                topic = segs[1]
    if topic and chapter and topic == chapter:
        chapter = ""
    if topic == title:
        topic = ""
    if chapter == title:
        chapter = ""
    return topic, chapter


STOPWORDS = set("""aber alle allem allen aller alles als also am an ander andere anderem anderen anderer anderes auch auf aus bei beim bin bis bist da dadurch daher darum das dass dein deine dem den denn der des dessen deshalb die dies diese diesem diesen dieser dieses doch dort du durch ein eine einem einen einer eines er es etwas euer eure für gegen gewesen hab habe haben hat hatte hatten hier hin hinter ich ihm ihn ihnen ihr ihre ihrem ihren ihrer ihres im in indem ins ist ja jede jedem jeden jeder jedes jene jenem jenen jener jenes jetzt kann kein keine keinem keinen keiner keines können könnte machen man manche meinem meinen meiner mich mir mit muss musste nach nachdem nein nicht nichts noch nun nur ob oder ohne sehr sein seine seinem seinen seiner seines selbst sich sie sind so solche solchem solchen solcher solches soll sollte sondern sonst über um und uns unser unsere unter vom von vor während war waren warst was weg weil weiter welche welchem welchen welcher welches wenn werde werden wie wieder will wir wird wirst wo wollen wollte würde würden zu zum zur zwar zwischen sowie bzw ca mehr etwa dabei dazu deren deren""".split())


def _norm_word(w):
    w = w.lower().replace("ß", "ss").replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
    import unicodedata
    w = unicodedata.normalize("NFD", w)
    return "".join(c for c in w if unicodedata.category(c) != "Mn")


def compact_text(lines, known, budget):
    """Voller Text, falls er ins Budget passt. Sonst werden ganze Sätze
    ausgewählt: zuerst Sätze mit Begriffen, die sonst nirgends im Index der
    Seite (Titel, Überschriften) vorkommen, in Dokumentreihenfolge, bis das
    Budget erschöpft ist. So bleiben seltene Suchbegriffe auffindbar und die
    Auszüge lesbar."""
    full = " · ".join(lines)
    if len(full) <= budget:
        return full
    sentences = []
    for li, line in enumerate(lines):
        parts = re.split(r'(?<=[.!?;])\s+(?=[A-ZÄÖÜ0-9„"(])', line)
        merged = []
        for s in parts:
            s = s.strip()
            if not s:
                continue
            # Abkürzungen nicht als Satzende werten (z. B. "ca.", "v. Chr.", "u. a.")
            if merged and (len(s) < 25 or re.search(r"(?:^|\s)(?:[A-Za-zÄÖÜäöü]|ca|bzw|Jh|Jhd|Chr|Nr|vgl|Abb|z\.\s?B|u\.\s?a|d\.\s?h|sog|geb|gest|lat|griech|engl|frz|Mio|Mrd|Jh\.)\.$", merged[-1])):
                merged[-1] = merged[-1] + " " + s
            else:
                merged.append(s)
        for s in merged:
            sentences.append((li, s))
    known_words = set(known)
    doc_words = []
    df = {}
    for _, s in sentences:
        ws = {_norm_word(w) for w in re.findall(r"[\wÄÖÜäöüß]+", s)}
        ws = {w for w in ws if len(w) > 2 and w not in STOPWORDS}
        doc_words.append(ws)
        for w in ws:
            df[w] = df.get(w, 0) + 1
    scored = []
    for i, (li, s) in enumerate(sentences):
        novel = [w for w in doc_words[i] if w not in known_words]
        score = sum(1.0 / df[w] for w in novel) / (1 + len(s) / 160.0)
        # Anfang der Seite leicht bevorzugen (Einleitung)
        if i < 2:
            score += 0.5
        scored.append((score, i))
    chosen = set()
    used = 0
    for score, i in sorted(scored, key=lambda x: (-x[0], x[1])):
        cost = len(sentences[i][1]) + 3
        if used + cost > budget:
            continue
        chosen.add(i)
        used += cost
    out = []
    prev_li = None
    for i in sorted(chosen):
        li, s = sentences[i]
        if out:
            out.append(" · " if li != prev_li else " ")
        out.append(s)
        prev_li = li
    res = "".join(out)
    return res if res else full[:budget]


def parse_page(path):
    src = open(path, encoding="utf-8").read()
    p = PageParser()
    p.feed(src)
    p.close()
    return p


def index_files():
    tracked = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode("utf-8").split(chr(0))
    allowed = {f for f in tracked if f and "/" not in f and f.endswith(".html")}
    for arg in sys.argv[1:]:
        if arg == "--verbose":
            continue
        path = os.path.abspath(arg if os.path.isabs(arg) else os.path.join(os.getcwd(), arg))
        if not os.path.isfile(path):
            path = os.path.abspath(os.path.join(ROOT, arg))
        if (os.path.dirname(path) != os.path.abspath(ROOT)
                or not path.endswith(".html") or not os.path.isfile(path)):
            raise SystemExit(f"Ungültige HTML-Seite: {arg}")
        allowed.add(os.path.basename(path))
    return sorted(f for f in allowed if os.path.isfile(os.path.join(ROOT, f)))


def build(budget):
    files = index_files()
    pages = []
    for fname in files:
        p = parse_page(os.path.join(ROOT, fname))
        title_tag = strip_suffix("".join(p.title_parts))
        h1 = clean(EMOJI_RE.sub(" ", "".join(p.h1)))
        title = h1 or title_tag or fname
        section = detect_section(fname, p)
        topic, chapter = topic_chapter(fname, p, section, title)
        lines = clean_lines(p.text)
        heads = []
        seen = set()
        for h in p.headings:
            key = (h["text"], h["id"])
            if key in seen:
                continue
            seen.add(key)
            heads.append([h["text"], h["id"]])
        head_texts = {h[0] for h in heads}
        body_lines = [l for l in lines if l not in head_texts and l != title]
        entry = {"url": fname, "title": title, "section": section}
        if topic:
            entry["topic"] = topic
        if chapter:
            entry["chapter"] = chapter
        if title_tag and title_tag != title and title_tag not in (topic, chapter):
            entry["alt"] = title_tag
        entry["headings"] = heads
        known = set()
        for src_txt in [title, title_tag, topic, chapter] + [h[0] for h in heads]:
            for w in re.findall(r"[\wÄÖÜäöüß]+", src_txt or ""):
                known.add(_norm_word(w))
        body_lines = [l for l in body_lines if l.lower() not in ("quellen", "quellen:")]
        entry["text"] = compact_text(body_lines, known, budget)
        pages.append(entry)
    return pages


def serialize(pages):
    return json.dumps({"version": 1, "pages": pages}, ensure_ascii=False, separators=(",", ":")) + "\n"


def main():
    budget = 20000
    pages = build(budget)
    size = len(serialize(pages).encode("utf-8"))
    while size > MAX_BYTES and budget > 300:
        budget = int(budget * 0.9)
        pages = build(budget)
        size = len(serialize(pages).encode("utf-8"))
    data = serialize(pages)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        f.write(data)
    sections = {}
    for e in pages:
        sections[e["section"]] = sections.get(e["section"], 0) + 1
    print(f"Indexiert: {len(pages)} Seiten -> {os.path.relpath(OUT, ROOT)} ({size / 1024:.1f} KB, Textbudget {budget} Zeichen/Seite)")
    print("Bereiche: " + ", ".join(f"{k} {v}" for k, v in sorted(sections.items())))
    if "--verbose" in sys.argv:
        for e in pages:
            print(f"  {e['url']}: [{e['section']}] {e['title']} | {e.get('topic', '')} | {e.get('chapter', '')} | H {len(e['headings'])} | T {len(e['text'])}")


if __name__ == "__main__":
    main()

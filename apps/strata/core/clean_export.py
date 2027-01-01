"""Defensa de exportación: las anotaciones nunca forman parte del manuscrito."""
from html.parser import HTMLParser
from html import escape

VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}
BLOCKED_TAGS = {"script", "style", "iframe", "object", "embed", "svg", "math", "link", "meta", "base"}


class CleanDocument(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.output = []
        self.stack = []

    def handle_starttag(self, tag, attrs):
        tag_low = (tag or "").lower()
        values = dict(attrs); classes = (values.get("class") or "").split()
        evidence = values.get("data-layer-kind") == "evidence"
        ignore = (values.get("data-export") == "ignore" or any(c in classes for c in ("strata-layer-annotation", "layer-block", "note-card", "strata-manual-break"))) and not evidence
        hidden = (self.stack[-1][1] if self.stack else False) or ignore or tag_low in BLOCKED_TAGS
        unwrap = evidence or (tag_low == "span" and "layer-inline" in classes)
        # Legacy in-line notes without evidence metadata are annotations, too.
        if "layer-inline" in classes and not evidence:
            hidden = True
        if not hidden and not unwrap:
            clean = []
            for k, v in attrs:
                k_low = (k or "").lower()
                if k_low.startswith("data-layer") or k_low == "data-export" or k_low.startswith("on"):
                    continue
                val_str = (v or "").strip()
                if k_low in ("href", "src"):
                    val_low = "".join(val_str.split()).lower()
                    if val_low.startswith(("javascript:", "vbscript:", "data:text/html")):
                        continue
                clean.append((k, v))
            self.output.append("<" + tag + "".join(f' {k}="{escape(v or "", quote=True)}"' for k, v in clean) + ">")
        if tag_low not in VOID:
            self.stack.append((tag_low, hidden, unwrap))

    def handle_endtag(self, tag):
        if tag in VOID or not self.stack:
            return
        _, hidden, unwrap = self.stack.pop()
        if not hidden and not unwrap:
            self.output.append(f"</{tag}>")

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in VOID: self.handle_endtag(tag)

    def handle_data(self, data):
        if not self.stack or not self.stack[-1][1]: self.output.append(data)

    def handle_entityref(self, name): self.handle_data(f"&{name};")
    def handle_charref(self, name): self.handle_data(f"&#{name};")


def clean_export_html(raw):
    parser = CleanDocument()
    parser.feed(raw or "")
    return "".join(parser.output)

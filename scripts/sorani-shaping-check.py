"""Binary font regression check. Requires fonttools and uharfbuzz; no font edits."""
import json
from pathlib import Path
from fontTools.ttLib import TTFont
import uharfbuzz as hb

ROOT = Path(__file__).resolve().parents[1]
FONTS = ROOT / "rork-2026-main/expo/assets/fonts"


def shape(filename, text, language):
    data = (FONTS / filename).read_bytes()
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    buffer.language = language
    hb.shape(hb.Font(hb.Face(data)), buffer)
    names = TTFont(FONTS / filename).getGlyphOrder()
    return [(names[g.codepoint], g.cluster) for g in buffer.glyph_infos]


cases = 0
evidence = []
# The cluster can include a separate hamza mark as well as its joining base.
positions = [("isolated", "\u0626", 0), ("initial", "\u0626\u06d5\u0645", 0),
             ("medial", "\u0628\u0626\u0628", 1), ("final", "\u0628\u0626", 1)]
for font in ["Rudaw-Regular.ttf", "NotoSansArabic-Bold.ttf"]:
    for language in ["ckb", "ku", "ar", "en"]:
        forms = {}
        for position, word, cluster in positions:
            glyphs = shape(font, word, language)
            assert all(glyph != ".notdef" for glyph, _ in glyphs), (font, language, word)
            forms[position] = tuple(glyph for glyph, index in glyphs if index == cluster)
            assert forms[position], (font, position)
            cases += 1
        assert len(set(forms.values())) == 4, (font, language, forms)
        evidence.append({"font": font, "language": language, "forms": forms})
        # Decomposed keyboard input must shape identically without rewriting user text.
        assert [g for g, _ in shape(font, "\u0626\u06d5\u0645", language)] == [g for g, _ in shape(font, "\u064a\u0654\u06d5\u0645", language)]
        cases += 1

# Regression reproducer: the inactive old bold face loses KUR joining features.
word = "\u0626\u06ce\u0645\u06d5"
assert shape("Rudaw-Bold.ttf", word, "ckb") != shape("Rudaw-Bold.ttf", word, "en")
for font in ["Rudaw-Regular.ttf", "NotoSansArabic-Bold.ttf"]:
    assert shape(font, word, "ckb") == shape(font, word, "en")
    cases += 1
print(json.dumps({"passed": cases, "old_bold_bug_reproduced": True, "evidence": evidence}, indent=2))

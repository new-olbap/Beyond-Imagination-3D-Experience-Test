"""Cuts the label typeface: Shippori Mincho Medium, Latin only, refitted for this copy.
   npm pack @fontsource/shippori-mincho@5.3.1 && tar xf fontsource-*.tgz && python subset.py package/files
(fonttools + brotli). The OFL text next to it applies to the result; the family declares no reserved name."""
import sys
from pathlib import Path
from fontTools import subset
from fontTools.feaLib.builder import addOpenTypeFeaturesFromString
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont

src, out = Path(sys.argv[1]), Path(__file__).parent / 'ShipporiMincho-Medium.label.woff2'
load = lambda w: TTFont(src / f'shippori-mincho-latin-{w}-normal.woff2')
font, bold = load(500), load(700)
o = subset.Options(); o.layout_features = []; o.hinting = False; o.name_IDs = [0, 1, 2, 4, 5, 6, 13, 14]; o.notdef_outline = True; o.drop_tables += ['vhea', 'vmtx']
s = subset.Subsetter(o); s.populate(unicodes=[*range(32, 127), *map(ord, '\u00a0«»·’‘“”–—…×ŒœÀÂÇÈÉÊËÎÏÔÙÛÜŸàâçèéêëîïôùûüÿ')]); s.subset(font)
cmap, glyf, hmtx = font.getBestCmap(), font['glyf'], font['hmtx']

def draw(char, m, adv, of=font):
    """Redraws a character from one of the masters through an affine map, with a new advance."""
    g, pen, name = of.getGlyphSet(), TTGlyphPen(None), cmap[ord(char)]
    g[of.getBestCmap()[ord(',' if char == '’' else char)]].draw(TransformPen(pen, m)); glyf[name] = pen.glyph()
    b = BoundsPen(font.getGlyphSet()); font.getGlyphSet()[name].draw(b); hmtx[name] = (adv, round(b.bounds[0]))

FIG = 556
for c in '0123456789':  # tabular: live counts must not move the line
    w = hmtx[cmap[ord(c)]][0]; draw(c, (1, 0, 0, 1, round((FIG - w) / 2), 0), FIG)
draw(',', (1, 0, 0, 1.2, 14, -38), 250, bold)  # the original comma reads as a full stop at 15 px
draw('’', (1, 0, 0, 1.04, -4, 618), 214, bold)  # the original apostrophe floats above the ascenders
for code, w in ((0x2007, FIG), (0x2008, 250), (0x202f, 150)):  # figure, punctuation and narrow no-break spaces
    n = f'uni{code:04X}'; font.setGlyphOrder([*font.getGlyphOrder(), n]); glyf[n] = TTGlyphPen(None).glyph(); hmtx[n] = (w, 0)
    for t in font['cmap'].tables:
        if t.isUnicode(): t.cmap[code] = n
G = lambda chars: '[' + ' '.join(cmap[ord(c)] for c in chars) + ']'
addOpenTypeFeaturesFromString(font, f"""languagesystem DFLT dflt; languagesystem latn dflt; feature kern {{
  pos {G('T')} {G('aeocsèéêâô')} -86; pos {G('T')} {G('ur')} -52; pos {G('V')} {G('aeocèéêâô')} -58; pos {G('W')} {G('aeocèéêâô')} -44; pos {G('VW')} {G('uri')} -26;
  pos {G('P')} {G('aeocèéêâô')} -14; pos {G('r')} {G('.,')} -46; pos {G('vwy')} {G('.,')} -52; pos {G('’')} {G('aeoéêèîi')} -18; pos {G('L')} {G('’')} -60;
  pos {G('t')} space 44; pos space {G('t')} 26; pos {G('.,')} space 14; }} kern;""")
font['name'].setName(font['name'].getDebugName(5) + '; Latin subset, tabular figures, comma and apostrophe redrawn, kerned', 5, 3, 1, 0x409)
font.flavor = 'woff2'; font.save(out)

check = TTFont(out); cm = check.getBestCmap()
assert len({check['hmtx'][cm[ord(c)]][0] for c in '0123456789\u2007'}) == 1, 'figures are not tabular'
assert not [c for c in 'ŒœÎîÉéèàçêôûâ’«»:.,\u00a0\u202f\u2008' if ord(c) not in cm], 'missing glyph'
print(out.name, out.stat().st_size, 'bytes', len(cm), 'characters')

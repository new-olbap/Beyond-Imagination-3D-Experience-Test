# The storyteller's voice, close and warm: the lowest notes held back so that a telephone can say them, the words brought forward, an even level, a small room around it.
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, lfilter, fftconvolve, resample_poly
SR = 48000
def bell(x, f, db, q=1.): # one band of an equaliser (RBJ)
    A = 10 ** (db / 40); w = 2 * np.pi * f / SR; al = np.sin(w) / (2 * q); b = np.array([1 + al * A, -2 * np.cos(w), 1 - al * A]); a = np.array([1 + al / A, -2 * np.cos(w), 1 - al / A]); return lfilter(b / a[0], a / a[0], x)
def shelf(x, f, db, hi): # what lies above (or below) f, louder by db
    A = 10 ** (db / 40); w = 2 * np.pi * f / SR; c, r = np.cos(w), 2 * np.sqrt(A) * np.sin(w) / 2 * np.sqrt(2); s = -1 if hi else 1
    b = A * np.array([(A + 1) - s * (A - 1) * c + r, s * 2 * ((A - 1) - s * (A + 1) * c), (A + 1) - s * (A - 1) * c - r]); a = np.array([(A + 1) + s * (A - 1) * c + r, -s * 2 * ((A - 1) + s * (A + 1) * c), (A + 1) + s * (A - 1) * c - r]); return lfilter(b / a[0], a / a[0], x)
def even(x, thr=-24., ratio=2.6, at=.008, rel=.14): # compressor on a slow level
    e = np.abs(x); ka, kr = np.exp(-1 / (at * SR)), np.exp(-1 / (rel * SR)); step = 24; m = e[:len(e) // step * step].reshape(-1, step).max(1); g = np.empty(len(m)); v = 0.
    for i, u in enumerate(m): k = (ka if u > v else kr) ** step; v = k * v + (1 - k) * u; g[i] = v
    db = 20 * np.log10(g + 1e-6); return x * np.interp(np.arange(len(x)), np.arange(len(g)) * step + step / 2, 10 ** (-np.maximum(db - thr, 0) * (1 - 1 / ratio) / 20))
r_ = np.random.default_rng(3); t_ = np.arange(int(.5 * SR)) / SR; ROOM = r_.standard_normal((len(t_), 2)) * np.exp(-t_ * 13)[:, None]; ROOM = sosfilt(butter(2, [220, 4200], 'band', fs=SR, output='sos'), ROOM, 0); ROOM[:int(.011 * SR)] = 0; ROOM /= np.sqrt((ROOM ** 2).sum(0)).mean()
def warm(path, room=.10):
    """reads a line, gives it back in stereo at 48 kHz, all lines at the same level"""
    x, r = sf.read(path, dtype='float64'); x = x if x.ndim == 1 else x.mean(1); x = resample_poly(x, SR, r) if r != SR else x; x = sosfilt(butter(2, 58, 'high', fs=SR, output='sos'), x); x = x / np.sqrt(np.mean(x[np.abs(x) > .03 * np.abs(x).max()] ** 2)) * .12
    x = shelf(x, 140, -3.0, False); x = bell(x, 230, 1.2, .9); x = bell(x, 1000, 2.2, .7); x = bell(x, 3200, 3.2, .8); x = shelf(x, 8500, -1., True); x = even(x); x = np.tanh(x * 1.5) / 1.5; x = x / np.sqrt(np.mean(x[np.abs(x) > .03 * np.abs(x).max()] ** 2)) * .16
    n = int(.012 * SR); x[:n] *= np.linspace(0, 1, n); x[-n:] *= np.linspace(1, 0, n); x = np.concatenate([x, np.zeros(int(.5 * SR))]); return (np.stack([x, x], 1) + room * np.stack([fftconvolve(x, ROOM[:, c])[:len(x)] for c in range(2)], 1)).astype(np.float32)

# Reads the story aloud: python tools/film/say.py <model dir> <outdir> [--takes 6] [--speed .7] [--only a01,a02]
# The voice is Supertonic 3 (its fifth man, a storyteller), through sherpa-onnx: the folder sherpa-onnx-supertonic-3-tts-int8-2026-05-11 of the sherpa-onnx releases.
# Every line of lines.json is read several times. The reading that comes down best at its end is kept, as a storyteller's does.
import json, os, sys, numpy as np, soundfile as sf
def pitch(x, sr):
    """(second, Hz) every hundredth of a second where there is a voice, by autocorrelation"""
    x = x[::max(1, sr // 11025)]; r = sr / max(1, sr // 11025); n = int(.04 * r); out = []; top = np.abs(x).max()
    for i in range(0, len(x) - 2 * n, int(.01 * r)):
        w = x[i:i + 2 * n] * np.hanning(2 * n)
        if np.abs(w).max() < .06 * top: continue
        c = np.fft.irfft(np.abs(np.fft.rfft(w, 4 * n)) ** 2)[:2 * n]; lo, hi = int(r / 240), int(r / 55); k = lo + int(np.argmax(c[lo:hi]))
        if c[k] > .4 * c[0]: out.append((i / r, r / k))
    return np.array(out)
def fall(x, sr):
    """semitones between the end of a line and its middle, and the pitch of the line in Hz"""
    p = pitch(x, sr)
    if len(p) < 12: return 0., 0.
    f = 12 * np.log2(p[:, 1] / 100); m = np.median(f); f = np.where(f - m > 9, f - 12, np.where(f - m < -9, f + 12, f)); return float(np.median(f[p[:, 0] > p[-1, 0] - .22]) - np.median(f)), float(100 * 2 ** (m / 12))
if __name__ == '__main__':
    import sherpa_onnx as so
    a = sys.argv[1:]; opt = lambda k, d: a[a.index('--' + k) + 1] if '--' + k in a else d; d = a[0]; os.makedirs(a[1], exist_ok=True); lines = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lines.json'), encoding='utf-8'))
    names = ['duration_predictor.int8.onnx', 'text_encoder.int8.onnx', 'vector_estimator.int8.onnx', 'vocoder.int8.onnx', 'tts.json', 'unicode_indexer.bin', 'voice.bin']; tts = so.OfflineTts(so.OfflineTtsConfig(model=so.OfflineTtsModelConfig(supertonic=so.OfflineTtsSupertonicModelConfig(*[f'{d}/{n}' for n in names]), num_threads=4)))
    for i, text in lines.items():
        if '--only' in a and i not in opt('only', '').split(','): continue
        best = None
        for k in range(int(opt('takes', 6))):
            g = so.GenerationConfig(); g.sid = 9; g.speed = float(opt('speed', .7)); g.num_steps = 24; g.extra = {'lang': 'fr'}; r = tts.generate(text, g); x = np.array(r.samples, np.float32); sr = r.sample_rate; e = np.convolve(np.abs(x), np.ones(441) / 441, 'same'); on = np.flatnonzero(e > .012 * e.max() + 2e-4); x = x[max(0, on[0] - int(.03 * sr)):on[-1] + int(.12 * sr)] # without the silence around it
            down, hz = fall(x, sr); cost = max(0, down + 3.5) + abs(12 * np.log2(max(hz, 40) / 91)); best = (cost, x, down, hz) if best is None or cost < best[0] else best
        sf.write(f'{a[1]}/{i}.wav', best[1], sr); print(f'{i} {len(best[1]) / sr:.2f} s, {best[3]:.0f} Hz, ends {best[2]:+.1f} semitones: {text}', flush=True)

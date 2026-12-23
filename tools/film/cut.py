# Cuts the film: python tools/film/cut.py <cut.json> <part> <pictures dir> <out.mp4> [--audio mix.wav] [--size 1080x1920] [--stills dir every]
# About 7 Mb/s: a part stays under the 72 MB that TikTok takes from an Android phone.
# A clip: { shot, at, len, fade, back }: seconds of the film; it dissolves into the one before it during `fade`. Pictures named 0007h.jpg lie half way between 0007.jpg and 0008.jpg (between.py).
import json, sys, os, subprocess, numpy as np, cv2; cv2.setNumThreads(1)
a = sys.argv[1:]; opt = lambda k, d=None: a[a.index('--' + k) + 1] if '--' + k in a else d
plan, part, src, out = json.load(open(a[0])), a[1], a[2], a[3]; W, H = map(int, opt('size', '1080x1920').split('x')); FPS = plan['fps']; P = plan['parts'][part]; clips = P['clips']; N = round(P['end'] * FPS)
meta = {c['shot']: json.load(open(f"{src}/{c['shot']}.json")) if os.path.exists(f"{src}/{c['shot']}.json") else None for c in clips}; ease = lambda u: u * u * (3 - 2 * u)
def picture(c, t):
    m = meta[c['shot']]
    if not m: return np.zeros((H, W, 3), np.float32)
    u = t - c['at']; u = c['len'] - u if c.get('back') else u; h = min(max(round(u * m['fps'] * 2), 0), 2 * (m['n'] - 1)); f = f"{src}/{c['shot']}/{h // 2:04d}"; g = f + 'h.jpg' if h % 2 and os.path.exists(f + 'h.jpg') else f + '.jpg'; im = cv2.imread(g)
    if im.shape[1] < W: im = cv2.resize(im, (W, H), interpolation=cv2.INTER_LANCZOS4).astype(np.float32); return np.clip(im + .45 * (im - cv2.GaussianBlur(im, (0, 0), 1)), 0, 255) # filmed a little smaller: given back its edge
    return (cv2.resize(im, (W, H), interpolation=cv2.INTER_AREA) if im.shape[1] > W else im).astype(np.float32)
def frame(k):
    t = k / FPS; on = [c for c in clips if c['at'] <= t < c['at'] + c['len'] or c is clips[-1] and t >= c['at']]; im = picture(on[0], t)
    for c in on[1:]: m = ease(min((t - c['at']) / max(c['fade'], 1e-6), 1)); im = im + (picture(c, t) - im) * m
    u = min((P['end'] - t) / P.get('dark', .9), 1); im = im * ease(u) if u < 1 else im; return np.clip(im + .5, 0, 255).astype(np.uint8)
if opt('stills'):
    d, e = opt('stills'), float(a[a.index('--stills') + 2]); os.makedirs(d, exist_ok=True)
    for j, k in enumerate(range(0, N, max(1, round(e * FPS)))): im = frame(k); cv2.putText(im, f'{k / FPS:.1f}', (8, 26), cv2.FONT_HERSHEY_SIMPLEX, .7, (0, 220, 255), 2); cv2.imwrite(f'{d}/{j:04d}.jpg', im)
    sys.exit()
cmd = ['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-'] + (['-i', opt('audio')] if opt('audio') else []) + ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', opt('preset', 'slow'), '-crf', opt('crf', '16'), '-profile:v', 'high', '-maxrate', '7600k', '-bufsize', '15M', '-g', str(FPS * 2), '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'] + (['-c:a', 'aac', '-b:a', '256k', '-ar', '48000', '-shortest'] if opt('audio') else []) + ['-movflags', '+faststart', out]
if __name__ == '__main__': # on a Mac and on Windows every worker reads this file again
    from multiprocessing import Pool
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    with Pool() as pool: [p.stdin.write(im.tobytes()) for im in pool.imap(frame, range(N), 2)]
    p.stdin.close(); sys.exit(p.wait())

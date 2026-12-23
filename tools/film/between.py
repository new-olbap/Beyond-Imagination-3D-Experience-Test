# The picture between two pictures, by optical flow both ways. between(a, b) -> middle picture (BGR, uint8)
import cv2, numpy as np
def flow(a, b, k=.5): # measured at half size, on the light only
    g = [cv2.cvtColor(cv2.resize(x, None, fx=k, fy=k, interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY) for x in (a, b)]; d = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM); d.setFinestScale(1); d.setVariationalRefinementIterations(5); f = d.calc(g[0], g[1], None); return cv2.resize(f, (a.shape[1], a.shape[0]), interpolation=cv2.INTER_LINEAR) / k
def between(a, b, u=.5):
    h, w = a.shape[:2]; X, Y = np.meshgrid(np.arange(w, dtype=np.float32), np.arange(h, dtype=np.float32)); f, g = flow(a, b), flow(b, a); R = lambda im, F, s: cv2.remap(im, X + F[..., 0] * s, Y + F[..., 1] * s, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)
    # where each half-way flow came from: one step of fixed point is enough for calm pictures
    fa, gb = R(f, f, -u), R(g, g, -(1 - u)); A, B = R(a, fa, -u).astype(np.float32), R(b, gb, -(1 - u)).astype(np.float32)
    ea, eb = (np.linalg.norm(F + R(G, F, 1), axis=2) for F, G in ((f, g), (g, f))); wa, wb = np.exp(-R(ea, fa, -u) * .7) * (1 - u) + 1e-3, np.exp(-R(eb, gb, -(1 - u)) * .7) * u + 1e-3; m = (wa / (wa + wb))[..., None]
    return np.clip(A * m + B * (1 - m), 0, 255).astype(np.uint8)
def one(a): cv2.setNumThreads(1); d, k = a; cv2.imwrite(f'{d}/{k:04d}h.jpg', between(cv2.imread(f'{d}/{k:04d}.jpg'), cv2.imread(f'{d}/{k + 1:04d}.jpg')), [cv2.IMWRITE_JPEG_QUALITY, 95])
if __name__ == '__main__': # python tools/film/between.py <pictures dir> [shot …]: writes 0007h.jpg between 0007.jpg and 0008.jpg, unless the shot was filmed whole, at 24 a second
    import json, os, sys; from multiprocessing import Pool
    root = sys.argv[1]; dirs = [f'{root}/{s}' for s in sys.argv[2:] or sorted(os.listdir(root)) if os.path.isdir(f'{root}/{s}') and json.load(open(f'{root}/{s}.json'))['fps'] < 24]; todo = [(d, k) for d in dirs for k in range(len([x for x in os.listdir(d) if x[4:] == '.jpg']) - 1) if not os.path.exists(f'{d}/{k:04d}h.jpg')]
    with Pool() as p: p.map(one, todo, 4)
    print(len(todo), 'pictures in between')

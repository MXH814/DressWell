"""Extract local image embeddings from public catalogue rows. No database access."""
import argparse
import concurrent.futures
import hashlib
import http.client
import io
import json
from pathlib import Path
import ssl
from urllib.parse import urlsplit

import mediapipe as mp
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
MODEL = ROOT / 'client/public/advisor-model/mobilenet_v3_small.tflite'
HOSTS = {'h2.appsimg.com', 'img.alicdn.com', 'gw.alicdn.com',
         *(f'g-search{i}.alicdn.com' for i in range(1, 4))}
SSL = ssl.create_default_context()
LIMIT = 2 * 1024 * 1024


def fetch(item):
    url = urlsplit(item['imageUrl'])
    if url.scheme != 'https' or url.netloc not in HOSTS:
        return None
    conn = http.client.HTTPSConnection(url.netloc, timeout=6, context=SSL)
    try:
        conn.request('GET', url.path + (('?' + url.query) if url.query else ''))
        response = conn.getresponse()
        if response.status != 200 or not response.getheader('Content-Type', '').startswith('image/'):
            return None
        data = response.read(LIMIT + 1)
        if len(data) <= LIMIT:
            return data
    except (OSError, http.client.HTTPException):
        pass
    finally:
        conn.close()
    return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, help='New private NDJSON file outside the repository')
    parser.add_argument('--catalog', type=Path, default=ROOT / 'data/products.sample.json')
    parser.add_argument('--per-platform', type=int, default=100)
    parser.add_argument('--example', type=Path, help='Optionally save one public original for recall testing')
    args = parser.parse_args()
    if hashlib.sha256(MODEL.read_bytes()).hexdigest() != 'bbbb4c51a55a53905af1daec995ca1aae355046f8839bb8c9f5ce9271394bc40':
        raise ValueError('Run npm run advisor:prepare in client first')
    items, counts = [], {}
    for row in json.loads(args.catalog.read_text())['items']:
        platform = row['platform']
        if urlsplit(row['imageUrl']).netloc in HOSTS and counts.get(platform, 0) < args.per_platform:
            counts[platform] = counts.get(platform, 0) + 1
            items.append(row)

    options = mp.tasks.vision.ImageEmbedderOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=str(MODEL)), l2_normalize=True)
    ready = {}
    with args.output.open('x') as out, mp.tasks.vision.ImageEmbedder.create_from_options(options) as model, \
            concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
        for item, body in zip(items, pool.map(fetch, items)):
            if not body:
                continue
            try:
                with Image.open(io.BytesIO(body), formats=('JPEG', 'PNG', 'WEBP')) as image:
                    if image.width * image.height > 12000000:
                        continue
                    rgb = np.asarray(image.convert('RGB'))
            except (OSError, ValueError, Image.DecompressionBombError):
                continue
            embedding = model.embed(mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)).embeddings[0].embedding
            if len(embedding) != 1024 or abs(np.linalg.norm(embedding) - 1) > 0.001:
                raise ValueError(f'Incompatible embedding, dimension {len(embedding)}')
            row = {key: item[key] for key in ('platform', 'externalId', 'imageUrl')}
            row['vector'] = embedding.round(7).tolist()
            row['sha256'] = hashlib.sha256(body).hexdigest()
            if args.example and not ready:
                with args.example.open('xb') as example:
                    example.write(body)
            print(json.dumps(row, allow_nan=False), file=out, flush=True)
            platform = row['platform']
            ready[platform] = ready.get(platform, 0) + 1
    print('Attempted', counts, 'indexed', ready)
    if not ready:
        raise SystemExit('No usable public images')


if __name__ == '__main__':
    main()

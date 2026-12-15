"""Read-only deployment gate. Only an explicit manual import may seed an empty catalog."""
import argparse
import hashlib
from http.client import HTTPConnection, HTTPSConnection
import json
import os
from pathlib import Path
import time
from urllib.parse import urlsplit


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--import-first-five", action="store_true")
args = parser.parse_args()
target = urlsplit(os.environ["SUPABASE_URL"])
token = os.environ["MAINTENANCE_API_TOKEN"]
if not token.strip() or (target.scheme != "https" and target.hostname != "127.0.0.1"):
    raise SystemExit("Missing maintenance token or insecure gateway URL")


def request(path, status, code=None, authorized=False, payload=None):
    connection = HTTPSConnection if target.scheme == "https" else HTTPConnection
    conn = connection(target.netloc, timeout=25)
    try:
        headers = {"x-maintenance-token": token} if authorized else {}
        body = None
        if payload is not None:
            body = json.dumps(payload, ensure_ascii=False).encode()
            headers["Content-Type"] = "application/json"
        conn.request("POST" if body else "GET", "/api/v1/product-pool/" + path, body, headers)
        response = conn.getresponse()
        if response.status != status:
            raise ValueError(f"{path}: expected HTTP {status}, got {response.status}")
        body = json.load(response)
        if code and (body.get("error") or {}).get("code") != code:
            raise ValueError(f"{path}: expected {code}")
        return body.get("data")
    finally:
        conn.close()


for attempt in range(5):
    try:
        data = request("stats", 200)
        if (not isinstance(data, dict) or not isinstance(data.get("totalProducts"), int)
                or not isinstance(data.get("platformGroups"), list)
                or sum(item["count"] for item in data["platformGroups"]) != data["totalProducts"]):
            raise ValueError("Invalid product counts")
        # Real IDs contain a SHA-256 digest. This ID cannot identify an import.
        request("batches/readiness", 403, "MAINTENANCE_TOKEN_INVALID")
        request("batches/readiness", 404, "BATCH_NOT_FOUND", authorized=True)
        break
    except (OSError, ValueError, KeyError, TypeError) as error:
        if attempt == 4:
            raise SystemExit(f"Product pool not ready: {error}") from None
        print(f"Waiting for Edge deployment ({attempt + 1}/5): {error}")
        time.sleep(4)

summary = f"Product pool: HTTP 200, {data['totalProducts']} products, batch authorization verified"
if args.import_first_five:
    if data["totalProducts"] != 0:
        raise SystemExit("First import requires an empty product pool. Check existing batches before retrying.")
    source = (Path(__file__).resolve().parents[2] / "data/products.sample.json").read_bytes()
    if hashlib.sha256(source.replace(b"\r\n", b"\n")).hexdigest() != (
        "f550d55504f92b2d13b8b0357c42354074551776544e01c613e9462c1f88ecec"
    ):
        raise SystemExit("Unexpected source catalog. Verify the source before importing.")
    catalog = json.loads(source)
    first = {}
    for item in catalog["items"]:
        first.setdefault(item["platform"], item)
    if set(first) != {"suning", "taobao", "tmall", "vipshop", "xianyu"}:
        raise SystemExit("Expected five platforms")
    batch = request("import", 200, authorized=True, payload={
        "batchSource": catalog["batchSource"], "items": list(first.values()),
    })
    batch_id = batch["batchId"]
    print(f"Committed batch {batch_id}")
    result = request("batches/" + batch_id, 200, authorized=True)
    after = request("stats", 200)
    if (batch != result or result["status"] != "completed"
            or result["totalCount"] != 5 or result["succeededCount"] != 5 or result["failedCount"] != 0
            or result["insertedCount"] != 5 or result["updatedCount"] != 0
            or after["totalProducts"] != 5
            or {g["platform"]: g["count"] for g in after["platformGroups"]} != dict.fromkeys(first, 1)):
        raise SystemExit(f"Reconcile committed batch {batch_id} before continuing")
    summary = f"Batch {batch_id}: 5 inserted, 0 updated, 0 failed, 0 to 5 products across five platforms"
print(summary)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
        print("- " + summary, file=output)

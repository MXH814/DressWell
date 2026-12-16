"""Run only against a fresh, disposable loopback Supabase and Edge proxy."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import time
from urllib.error import HTTPError
from urllib.parse import urlparse
from urllib.request import Request, urlopen


BASE = "http://127.0.0.1:" + str(int(os.getenv("POOL_TEST_PORT", "8000"))) + "/api/v1/product-pool"
STORE = os.environ["SUPABASE_URL"] + "/rest/v1"
TOKEN = {"x-maintenance-token": os.environ["MAINTENANCE_API_TOKEN"]}
SAMPLE = Path(__file__).resolve().parents[3] / "data/products.sample.json"


def call(url, body=None, headers=None, expected=200):
    req = Request(url, data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                  headers={"Content-Type": "application/json", **(headers or {})})
    try:
        res = urlopen(req, timeout=30)
    except HTTPError as error:
        res = error
    with res:
        allowed = (expected,) if isinstance(expected, int) else expected
        assert res.status in allowed, (url, res.status, expected)
        return json.load(res)


def db(role, path, *args, **kwargs):
    key = os.environ[role]
    return call(STORE + path, *args, headers={"apikey": key, "Authorization": "Bearer " + key}, **kwargs)


def main():
    if urlparse(STORE).hostname not in ("127.0.0.1", "localhost"):
        raise RuntimeError("Product tests require an isolated local database")
    sample = json.loads(SAMPLE.read_text())
    first = sample["items"][0]
    endpoint = BASE + "/import"
    stats = BASE + "/stats"
    assert call(stats)["data"]["totalProducts"] == 0
    # Auth runs before the request body is read.
    call(endpoint, {}, expected=403)
    call(endpoint, {}, {"x-maintenance-token": "wrong"}, 403)
    call(BASE + "/batches/missing", headers=TOKEN, expected=404)
    for items in ([], [first] * 501, [first, first], [first, {**first, "price": "junk"}]):
        call(endpoint, {**sample, "items": items}, TOKEN, 400)
    call(endpoint, {**sample, "items": [{**first, "title": "x" * 2100000}]}, TOKEN, 413)
    # No anon bypass, even via PostgREST. A duplicate forced through the
    # service-only RPC must roll the entire transaction back, including its batch.
    db("SUPABASE_ANON_KEY", "/rpc/dresswell_import_products", {"payload": sample}, expected=(401, 403, 404))
    duplicate = {**sample, "items": [first, first]}
    failure = db("SUPABASE_SERVICE_ROLE_KEY", "/rpc/dresswell_import_products",
                 {"payload": duplicate}, expected=(400, 500))
    assert failure["code"] == "21000"  # PostgreSQL cardinality violation
    assert db("SUPABASE_SERVICE_ROLE_KEY", "/ProductImportBatch?select=id") == []
    assert call(stats)["data"]["totalProducts"] == 0

    def upload(payload):
        result = call(endpoint, payload, TOKEN)
        assert result["success"] and result["data"]["status"] == "completed"
        return result["data"]

    start = time.monotonic()
    with ThreadPoolExecutor(max_workers=2) as workers:
        a, b = workers.map(upload, [sample, sample])
    assert a == b and a["insertedCount"] == a["succeededCount"] == a["totalCount"] == 500
    assert a["failedCount"] == a["updatedCount"] == 0
    batch_url = BASE + "/batches/" + a["batchId"]
    call(batch_url, expected=403)
    assert call(batch_url, headers=TOKEN)["data"] == a
    totals = call(stats)["data"]
    assert totals["totalProducts"] == 500 and len(totals["platformGroups"]) == 5
    assert all(group["count"] == 100 for group in totals["platformGroups"])
    print(f"Two concurrent 500-item submissions, one batch, five platforms: {(time.monotonic()-start)*1000:.0f} ms")

    query = "/Product?externalId=eq." + first["externalId"] + "&platform=eq." + first["platform"]
    original, = db("SUPABASE_SERVICE_ROLE_KEY", query)
    changed = {**first, "price": "12.34"}
    update = upload({**sample, "items": [changed, {**changed, "platform": "jd"}]})
    assert update["insertedCount"] == update["updatedCount"] == 1
    assert upload(sample) == a
    row, = db("SUPABASE_SERVICE_ROLE_KEY", query)
    assert row["id"] == original["id"] and row["priceAmount"] == "12.34" and row["priceValue"] == 12.34
    assert row["rawPayload"] == first["rawPayload"] and row["stockStatus"] == first["stockStatus"]
    assert row["sourceImageUrl"] == first["imageUrl"] and row["productUrl"] == first["productUrl"]
    assert call(stats)["data"]["totalProducts"] == 501
    assert len(db("SUPABASE_SERVICE_ROLE_KEY", "/ProductImportBatch?select=id")) == 2
    print("Token checks, rollback, key isolation, snapshot preservation and replay passed")


if __name__ == "__main__":
    main()

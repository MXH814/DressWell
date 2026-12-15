"""Read-only gate for the deployed gateway. Never create a probe batch."""
from http.client import HTTPConnection, HTTPSConnection
import json
import os
import time
from urllib.parse import urlsplit


target = urlsplit(os.environ["SUPABASE_URL"])
token = os.environ["MAINTENANCE_API_TOKEN"]
if not token.strip() or (target.scheme != "https" and target.hostname != "127.0.0.1"):
    raise SystemExit("Missing maintenance token or insecure gateway URL")


def get(path, status, code=None, authorized=False):
    connection = HTTPSConnection if target.scheme == "https" else HTTPConnection
    conn = connection(target.netloc, timeout=25)
    try:
        headers = {"x-maintenance-token": token} if authorized else {}
        conn.request("GET", "/api/v1/product-pool/" + path, headers=headers)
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
        data = get("stats", 200)
        if (not isinstance(data, dict) or not isinstance(data.get("totalProducts"), int)
                or not isinstance(data.get("platformGroups"), list)
                or sum(item["count"] for item in data["platformGroups"]) != data["totalProducts"]):
            raise ValueError("Invalid product counts")
        # Real IDs contain a SHA-256 digest. This ID cannot identify an import.
        get("batches/readiness", 403, "MAINTENANCE_TOKEN_INVALID")
        get("batches/readiness", 404, "BATCH_NOT_FOUND", authorized=True)
        break
    except (OSError, ValueError, KeyError, TypeError) as error:
        if attempt == 4:
            raise SystemExit(f"Product pool not ready: {error}") from None
        print(f"Waiting for Edge deployment ({attempt + 1}/5): {error}")
        time.sleep(4)

summary = f"Product pool: HTTP 200, {data['totalProducts']} products, batch authorization verified"
print(summary)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as output:
        print("- " + summary, file=output)

"""Run the real proxy against an isolated GoTrue, PostgREST and PostgreSQL stack."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
import subprocess
import threading
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import UUID, uuid4


SUPABASE_URL = os.environ["SUPABASE_URL"]
PROXY_URL = "http://127.0.0.1:8000/api/v1"
EMAIL = f"aidap-ci-{uuid4().hex}@example.com"
PASSWORD = uuid4().hex + "-A1"
CREDENTIALS = {"email": EMAIL, "password": PASSWORD}


def request(url, body, headers=None):
    req = Request(
        url,
        data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", **(headers or {})},
    )
    started = time.perf_counter()
    try:
        response = urlopen(req, timeout=15)
    except HTTPError as response_error:
        response = response_error
    with response:
        payload = json.load(response)
        return response.status, payload, (time.perf_counter() - started) * 1000


def sql(command):
    return subprocess.check_output(
        [
            "docker", "exec", "supabase_db_dresswell-aidap-ci",
            "psql", "-XAt", "-v", "ON_ERROR_STOP=1", "-U", "postgres", "-d",
            "postgres", "-c", command,
        ],
        text=True,
        timeout=15,
    ).strip()


def login():
    return request(f"{PROXY_URL}/auth/login", CREDENTIALS)


def assert_store_error(privilege):
    sql(f'REVOKE {privilege} ON TABLE public."User" FROM service_role;')
    try:
        status, payload, elapsed = login()
        assert status == 503, (privilege, status, payload.get("error"))
        assert payload["success"] is False and payload["data"] is None
        assert payload["error"]["code"] == "USER_SYNC_FAILED"
        print(f"{privilege} denied, login returned 503 without a user or token: {elapsed:.0f} ms")
    finally:
        sql(f'GRANT {privilege} ON TABLE public."User" TO service_role;')


def main():
    # Create an Auth identity while leaving the business-user row absent.
    status, payload, _ = request(
        f"{SUPABASE_URL}/auth/v1/signup",
        CREDENTIALS,
        {"apikey": os.environ["SUPABASE_ANON_KEY"]},
    )
    assert status == 200 and payload.get("access_token"), (status, payload.get("code"))
    auth_user_id = str(UUID(payload["user"]["id"]))
    persisted_users = f'SELECT id FROM public."User" WHERE "authUserId" = \'{auth_user_id}\';'

    sql('GRANT SELECT, INSERT ON TABLE public."User" TO service_role;')
    assert_store_error("SELECT")
    assert_store_error("INSERT")
    assert sql(persisted_users) == ""

    # Release the login calls together. Read back the winner directly from Postgres.
    attempts = 6
    barrier = threading.Barrier(attempts)

    def login_at_once(_):
        barrier.wait(timeout=5)
        return login()

    with ThreadPoolExecutor(max_workers=attempts) as executor:
        results = list(executor.map(login_at_once, range(attempts)))
    persisted_ids = sql(persisted_users).splitlines()
    assert len(persisted_ids) == 1, persisted_ids
    for status, response, _ in results:
        assert status == 200 and response["success"] is True, (status, response.get("error"))
        user = response["data"]["user"]
        assert user["userId"] == persisted_ids[0] and user["authUserId"] == auth_user_id
    latencies = [latency for _, _, latency in results]
    print(
        f"{attempts} concurrent first logins returned one persisted user ID: "
        f"{min(latencies):.0f}–{max(latencies):.0f} ms per request"
    )


if __name__ == "__main__":
    main()

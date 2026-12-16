"""Run the real proxy against an isolated GoTrue, PostgREST and PostgreSQL stack."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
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
OPENAPI_PATH = Path(__file__).resolve().parents[3] / "docs" / "api" / "openapi.yaml"


def build_contract_validator():
    assert OPENAPI_PATH.is_file(), f"Missing OpenAPI contract: {OPENAPI_PATH}"
    import yaml
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource
    from referencing.jsonschema import DRAFT202012

    doc = yaml.safe_load(OPENAPI_PATH.read_text(encoding="utf-8"))
    uri = "https://dresswell.local/openapi.yaml"
    registry = Registry().with_resource(
        uri, Resource.from_contents(doc, default_specification=DRAFT202012)
    )

    def assert_response_schema(response_name, payload):
        ref_schema = {
            "$ref": f"{uri}#/components/responses/{response_name}/content/application~1json/schema"
        }
        Draft202012Validator(ref_schema, registry=registry).validate(payload)

    return assert_response_schema


ASSERT_CONTRACT = build_contract_validator()


def request(url, body=None, headers=None, method=None):
    data = json.dumps(body).encode() if body is not None else None
    req = Request(
        url,
        data=data,
        method=method or ("POST" if body is not None else "GET"),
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
        ASSERT_CONTRACT("Error", payload)
        assert payload["success"] is False and payload["data"] is None
        assert payload["error"]["code"] == "USER_SYNC_FAILED"
        print(f"{privilege} denied, login returned 503 without a user or token: {elapsed:.0f} ms")
    finally:
        sql(f'GRANT {privilege} ON TABLE public."User" TO service_role;')


def main():
    registration = {
        "email": f"registration-{uuid4().hex}@example.com",
        "password": PASSWORD,
        "displayName": "契约回归成员",
    }
    status, payload, elapsed = request(f"{PROXY_URL}/auth/register", registration)
    assert status == 201 and payload["success"] is True, (status, payload)
    ASSERT_CONTRACT("Session", payload)
    assert payload["data"]["confirmationRequired"] is False
    assert payload["data"]["user"]["role"] == "member"
    assert payload["data"]["user"]["displayName"] == "契约回归成员"
    print(f"Registration returned contract-valid 201 Session: {elapsed:.0f} ms")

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
        ASSERT_CONTRACT("ActiveSession", response)
        assert response["data"]["confirmationRequired"] is False
        user = response["data"]["user"]
        assert user["role"] == "member"
        assert user["userId"] == persisted_ids[0] and user["authUserId"] == auth_user_id
    latencies = [latency for _, _, latency in results]
    print(
        f"{attempts} concurrent first logins returned one contract-valid ActiveSession: "
        f"{min(latencies):.0f}–{max(latencies):.0f} ms per request"
    )

    status, refreshed, elapsed = request(
        f"{PROXY_URL}/auth/refresh", {"refreshToken": results[0][1]["data"]["refreshToken"]}
    )
    assert status == 200 and refreshed["success"] is True, (status, refreshed)
    ASSERT_CONTRACT("ActiveSession", refreshed)
    assert refreshed["data"]["confirmationRequired"] is False
    assert refreshed["data"]["user"]["role"] == "member"
    assert refreshed["data"]["user"]["userId"] == persisted_ids[0]
    print(f"Refresh returned contract-valid 200 ActiveSession: {elapsed:.0f} ms")

    bearer = {"Authorization": f"Bearer {refreshed['data']['accessToken']}"}
    status, me_payload, elapsed = request(f"{PROXY_URL}/users/me", headers=bearer, method="GET")
    assert status == 200 and me_payload["success"] is True, (status, me_payload)
    ASSERT_CONTRACT("CurrentUser", me_payload)
    assert me_payload["data"]["userId"] == persisted_ids[0]
    assert me_payload["data"]["role"] == "member"
    print(f"GET /users/me returned contract-valid CurrentUser: {elapsed:.0f} ms")

    status, out_payload, elapsed = request(
        f"{PROXY_URL}/auth/logout", body={}, headers=bearer, method="POST"
    )
    assert status == 200 and out_payload["success"] is True, (status, out_payload)
    ASSERT_CONTRACT("LoggedOut", out_payload)
    assert out_payload["data"]["loggedOut"] is True
    print(f"POST /auth/logout returned contract-valid LoggedOut: {elapsed:.0f} ms")


if __name__ == "__main__":
    main()

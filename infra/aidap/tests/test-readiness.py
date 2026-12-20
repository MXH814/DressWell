"""Exercise deployment gates with branch fixtures and loopback HTTP endpoints."""
import contextlib
import http.server
import json
from pathlib import Path
import socket
import subprocess
import threading
import time
import unittest


READINESS = Path(__file__).resolve().parents[1] / "readiness.sh"


def bash(command, *args, data=None):
    return subprocess.run(
        ["bash", "-c", 'source "$1"; shift; ' + command, "_", str(READINESS), *args],
        input=data,
        text=True,
        capture_output=True,
        check=False,
        timeout=30,
    )


@contextlib.contextmanager
def readiness_server(api_status, examples_status=404, examples=None):
    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            if self.path == "/functions/v1/aidap-health":
                self.send_response(200)
            elif self.path == "/api/v1/health/ready":
                if api_status is None:
                    # Close the API connection without sending an HTTP response.
                    self.connection.shutdown(socket.SHUT_RDWR)
                    return
                self.send_response(api_status)
            elif self.path == "/api/v1/public/examples":
                self.send_response(examples_status)
                self.end_headers()
                self.wfile.write(json.dumps(examples).encode())
                return
            else:
                self.send_response(404)
            self.end_headers()

        def log_message(self, *_):
            pass

    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler) as server:
        thread = threading.Thread(target=server.serve_forever)
        thread.start()
        try:
            yield f"http://127.0.0.1:{server.server_port}"
        finally:
            server.shutdown()
            thread.join()


class ReadinessChecks(unittest.TestCase):
    def test_only_exact_branch_and_ready_workspace_can_continue(self):
        ready_other = {"BranchId": "other", "BranchStatus": "Running"}
        cases = [
            ("Running", [ready_other], "NotFound", False),
            ("Running", [ready_other, {"BranchId": "target", "BranchStatus": "Provisioning"}],
             "Provisioning", False),
            ("Starting", [{"BranchId": "target", "BranchStatus": "Ready"}], "Ready", False),
            ("Running", [{"BranchId": "target", "BranchStatus": "Running"}], "Running", True),
        ]
        for workspace, branches, expected, can_continue in cases:
            with self.subTest(workspace=workspace, branch=expected):
                result = bash(
                    'status="$(aidap_branch_status target)" || exit 2; '
                    'printf "%s\n" "$status"; aidap_target_ready "$1" "$status"',
                    workspace,
                    data=json.dumps({"branches": branches}),
                )
                self.assertEqual(result.stdout.strip(), expected)
                self.assertEqual(result.returncode, 0 if can_continue else 1)

    def test_full_release_needs_a_separate_upstream_root(self):
        for root in ("", "https://edge.test", "https://edge.test:443", "https://api.test/api/v1/",
                     "https://api.test:bad", "https://api.test?debug=true", "not a url"):
            with self.subTest(root=root):
                result = bash('UPSTREAM_API_BASE_URL="$1" aidap_validate_upstream https://edge.test', root)
                self.assertNotEqual(result.returncode, 0)
        self.assertEqual(bash('UPSTREAM_API_BASE_URL=https://api.test aidap_validate_upstream https://edge.test').returncode, 0)

    def test_creation_failure_stops_even_when_both_health_routes_are_green(self):
        cli = READINESS.with_name("cli.sh")
        with readiness_server(200) as url:
            self.assertEqual(bash('aidap_verify_endpoints "$1" infra', url).returncode, 0)
            result = bash("""
                set -eo pipefail
                source "$1"
                ve() {
                  case "$2" in
                    ListFunctions) echo '{"Result":{"Items":[]}}' ;;
                    CreateFunction) echo 'create failed' >&2; return 1 ;;
                    *) return 2 ;;
                  esac
                }
                FUNC_ID="$(aidap_ensure_api_function)"
                aidap_verify_endpoints "$2" infra
            """, str(cli), url)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("create failed", result.stderr)
            self.assertIn("without a veFaaS function ID", result.stderr)

    def test_full_release_checks_the_business_response(self):
        example = {"exampleId": "everyday-denim", "slots": [{"position": "top"}]}
        valid = {"success": True, "data": {"items": [example]}}
        for status, body, expected in [
            (503, {"success": False}, 1), (200, {"status": "ready"}, 1),
            (200, {"success": True, "data": {"items": []}}, 1),
            (200, valid, 0),
        ]:
            with self.subTest(status=status, body=body), readiness_server(200, status, body) as url:
                result = bash('aidap_verify_endpoints "$1" full', url)
                self.assertEqual(result.returncode, expected, result.stderr)

    def test_edge_success_does_not_hide_api_failure(self):
        for api_status, expected_code in ((200, "200"), (404, "404"), (503, "503"), (None, "000")):
            with self.subTest(api_status=api_status), readiness_server(api_status) as url:
                start = time.perf_counter()
                result = bash('aidap_verify_endpoints "$1"', url)
                elapsed = (time.perf_counter() - start) * 1000
                self.assertIn("aidap-health -> HTTP 200", result.stdout)
                self.assertIn(f"health/ready -> HTTP {expected_code}", result.stdout)
                self.assertEqual(result.returncode, 0 if api_status == 200 else 1)
                print(f"Readiness probe, API {expected_code}: {elapsed:.0f} ms")

    def test_vefaas_deploy_switch_is_separated_from_upstream_forwarding(self):
        # Pure AIDAP native mode and external UPSTREAM_API_BASE_URL without DEPLOY_VEFAAS_API=true
        # must both skip veFaaS publishing even when a Linux bundle exists.
        bundle = Path(__file__).resolve()
        cases = [
            ("full", "", "false", "Linux", str(bundle), False),
            ("full", "https://external-api.test", "false", "Linux", str(bundle), False),
            ("full", "https://external-api.test", "", "Linux", str(bundle), False),
            ("full", "", "true", "Linux", str(bundle), False),
            ("full", "https://external-api.test", "true", "Darwin", str(bundle), False),
            ("full", "https://external-api.test", "true", "Linux", str(bundle), True),
        ]
        for mode, upstream, flag, os_name, path, expected in cases:
            with self.subTest(mode=mode, upstream=upstream, flag=flag, os_name=os_name):
                res = bash(
                    'aidap_should_deploy_vefaas "$1" "$2" "$3" "$4" "$5"',
                    mode, upstream, flag, os_name, path,
                )
                self.assertEqual(res.returncode, 0 if expected else 1)

    def test_bootstrap_skips_vefaas_in_native_and_external_upstream_modes(self):
        bootstrap = READINESS.with_name("bootstrap-cloud.sh")
        for label, upstream in (
            ("pure_aidap_native", ""),
            ("external_upstream_only", "https://external-api.test"),
        ):
            with self.subTest(mode=label), readiness_server(
                200,
                200,
                {"success": True, "data": {"items": [{"exampleId": "everyday-denim", "slots": [{"position": "top"}]}]}},
            ) as url:
                res = subprocess.run(
                    [
                        "bash",
                        "-c",
                        r'''
                        set -euo pipefail
                        work="$(mktemp -d)"
                        trap 'rm -rf "$work"' EXIT
                        mkdir -p "$work/bin" "$work/repo/infra/aidap" "$work/repo/supabase/functions/api-proxy" \
                          "$work/repo/supabase/functions/aidap-health" "$work/repo/services/api-server/dist/src"
                        cp "$1" "$work/repo/infra/aidap/bootstrap-cloud.sh"
                        cp "$(dirname "$1")/cli.sh" "$work/repo/infra/aidap/cli.sh"
                        cp "$(dirname "$1")/readiness.sh" "$work/repo/infra/aidap/readiness.sh"
                        : >"$work/repo/infra/aidap/product-pool.sql"
                        : >"$work/repo/infra/aidap/client-api.sql"
                        : >"$work/repo/supabase/functions/api-proxy/index.ts"
                        : >"$work/repo/supabase/functions/api-proxy/client-api.ts"
                        : >"$work/repo/supabase/functions/aidap-health/index.ts"
                        : >"$work/repo/services/api-server/dist/src/main.js"
                        cat >"$work/repo/services/api-server/package.json" <<'JSON'
{"name":"@dresswell/api-server"}
JSON
                        cat >"$work/repo/infra/aidap/verify-product-pool.py" <<'PY'
print("stub pool verified")
PY
                        vefaas_log="$work/vefaas.calls"
                        cat >"$work/bin/ve" <<EOF
#!/usr/bin/env bash
if [[ "\$1" == "vefaas" ]]; then
  echo "\$*" >>"$vefaas_log"
  exit 99
fi
case "\$1:\$2" in
  sts:GetCallerIdentity) echo '{}' ;;
  aidap:DescribeWorkspaceDetail) echo 'Running' ;;
  aidap:DescribeSupabaseDeployEnvVars)
    cat <<'JSON'
{"Result":{"EnvVars":[
  {"Key":"POSTGRES_USER","Value":"postgres"},
  {"Key":"POSTGRES_PASSWORD","Value":"secret"},
  {"Key":"POSTGRES_HOST","Value":"127.0.0.1"},
  {"Key":"POSTGRES_DATABASE","Value":"postgres"},
  {"Key":"SUPABASE_URL","Value":"$2"},
  {"Key":"SUPABASE_ANON_KEY","Value":"anon"},
  {"Key":"SUPABASE_SERVICE_ROLE_KEY","Value":"service"}
]}}
JSON
    ;;
  *) echo '{}' ;;
esac
EOF
                        cat >"$work/bin/byted-supabase-cli" <<'EOF'
#!/usr/bin/env bash
case "$1:$2" in
  branches:list) echo '{"branches":[{"BranchId":"br-zappy-cow-0c18ba64","BranchStatus":"Running"}]}' ;;
  db:query) echo '{"rows":[{"cnt":1}]}' ;;
  storage:buckets) echo '[]' ;;
  *) echo '{}' ;;
esac
EOF
                        cat >"$work/bin/uname" <<'EOF'
#!/usr/bin/env bash
echo Linux
EOF
                        chmod +x "$work/bin/ve" "$work/bin/byted-supabase-cli" "$work/bin/uname"
                        HOME="$work" \
                          PATH="$work/bin:$PATH" \
                          SUPABASE_URL="$2" \
                          MAINTENANCE_API_TOKEN="tok" \
                          UPSTREAM_API_BASE_URL="$3" \
                          DEPLOY_VEFAAS_API="false" \
                          bash "$work/repo/infra/aidap/bootstrap-cloud.sh"
                        test ! -e "$vefaas_log"
                        ''',
                        "_",
                        str(bootstrap),
                        url,
                        upstream,
                    ],
                    text=True,
                    capture_output=True,
                    check=False,
                    timeout=30,
                )
                self.assertEqual(res.returncode, 0, res.stdout + "\n" + res.stderr)
                if upstream:
                    self.assertIn("skipping veFaaS deployment", res.stdout)
                else:
                    self.assertIn("Pure AIDAP Edge mode active", res.stdout)

    def test_bootstrap_zips_client_dist_for_pages_upload_and_reuses_existing_project(self):
        bootstrap = READINESS.with_name("bootstrap-cloud.sh")
        for scenario in ("create_and_bind", "reuse_unbound_existing", "reuse_bound"):
            with self.subTest(scenario=scenario), readiness_server(
                200,
                200,
                {"success": True, "data": {"items": [{"exampleId": "everyday-denim", "slots": [{"position": "top"}]}]}},
            ) as url:
                res = subprocess.run(
                    [
                        "bash",
                        "-c",
                        r'''
                        set -euo pipefail
                        work="$(mktemp -d)"
                        trap 'rm -rf "$work"' EXIT
                        mkdir -p "$work/bin" "$work/repo/infra/aidap" "$work/repo/supabase/functions/api-proxy" \
                          "$work/repo/supabase/functions/aidap-health" "$work/repo/client/dist/assets"
                        cp "$1" "$work/repo/infra/aidap/bootstrap-cloud.sh"
                        cp "$(dirname "$1")/cli.sh" "$work/repo/infra/aidap/cli.sh"
                        cp "$(dirname "$1")/readiness.sh" "$work/repo/infra/aidap/readiness.sh"
                        : >"$work/repo/infra/aidap/product-pool.sql"
                        : >"$work/repo/infra/aidap/client-api.sql"
                        : >"$work/repo/supabase/functions/api-proxy/index.ts"
                        : >"$work/repo/supabase/functions/api-proxy/client-api.ts"
                        : >"$work/repo/supabase/functions/aidap-health/index.ts"
                        printf '<!doctype html><title>DressWell</title>\n' >"$work/repo/client/dist/index.html"
                        printf 'console.log(1);\n' >"$work/repo/client/dist/assets/app.js"
                        cat >"$work/repo/infra/aidap/verify-product-pool.py" <<'PY'
print("stub pool verified")
PY
                        pages_log="$work/pages.calls"
                        cat >"$work/bin/ve" <<EOF
#!/usr/bin/env bash
case "\$1:\$2" in
  sts:GetCallerIdentity) echo '{}' ;;
  aidap:DescribeWorkspaceDetail) echo 'Running' ;;
  aidap:DescribeSupabaseDeployEnvVars)
    cat <<'JSON'
{"Result":{"EnvVars":[
  {"Key":"POSTGRES_USER","Value":"postgres"},
  {"Key":"POSTGRES_PASSWORD","Value":"secret"},
  {"Key":"POSTGRES_HOST","Value":"127.0.0.1"},
  {"Key":"POSTGRES_DATABASE","Value":"postgres"},
  {"Key":"SUPABASE_URL","Value":"$2"},
  {"Key":"SUPABASE_ANON_KEY","Value":"anon"},
  {"Key":"SUPABASE_SERVICE_ROLE_KEY","Value":"service"}
]}}
JSON
    ;;
  *) echo '{}' ;;
esac
EOF
                        cat >"$work/bin/byted-supabase-cli" <<EOF
#!/usr/bin/env bash
case "\$1:\$2" in
  branches:list) echo '{"branches":[{"BranchId":"br-zappy-cow-0c18ba64","BranchStatus":"Running"}]}' ;;
  db:query) echo '{"rows":[{"cnt":1}]}' ;;
  storage:buckets) echo '[]' ;;
  pages:upload)
    file="\$3"
    if [[ -d "\$file" ]]; then
      echo "pages resource path \"\$file\" is a directory" >&2
      exit 1
    fi
    python3 -c 'import sys, zipfile; names=set(zipfile.ZipFile(sys.argv[1]).namelist()); assert {"index.html","assets/app.js"} <= names, names' "\$file"
    echo "upload:\$(basename "\$file")" >>"$pages_log"
    echo '{"FileName":"web.zip","ProjectDeployResourceID":"res_zip_123"}'
    ;;
  pages:binding)
    echo "binding" >>"$pages_log"
    if [[ "$3" == "reuse_bound" ]]; then
      echo '{"PagesProject":{"PagesProjectId":"proj_bound"}}'
    else
      echo '{}'
    fi
    ;;
  pages:list)
    echo "list" >>"$pages_log"
    if [[ "$3" == "reuse_unbound_existing" ]]; then
      echo '{"Total":1,"Projects":[{"Name":"dresswell-web","ProjectID":"proj_existing"}]}'
    else
      echo '{"Total":0,"Projects":[]}'
    fi
    ;;
  pages:create)
    echo "create:\$3" >>"$pages_log"
    echo '{"ProjectID":"proj_created"}'
    ;;
  pages:bind)
    echo "bind:\$3" >>"$pages_log"
    echo '{}'
    ;;
  pages:sync)
    echo "sync" >>"$pages_log"
    echo '{}'
    ;;
  pages:deploy)
    echo "deploy:\$3:\$5" >>"$pages_log"
    echo '{}'
    ;;
  *) echo '{}' ;;
esac
EOF
                        chmod +x "$work/bin/ve" "$work/bin/byted-supabase-cli"
                        HOME="$work" \
                          PATH="$work/bin:$PATH" \
                          SUPABASE_URL="$2" \
                          MAINTENANCE_API_TOKEN="tok" \
                          bash "$work/repo/infra/aidap/bootstrap-cloud.sh"
                        cat "$pages_log"
                        ''',
                        "_",
                        str(bootstrap),
                        url,
                        scenario,
                    ],
                    text=True,
                    capture_output=True,
                    check=False,
                    timeout=30,
                )
                self.assertEqual(res.returncode, 0, res.stdout + "\n" + res.stderr)
                self.assertIn(".zip", res.stdout)
                if scenario == "create_and_bind":
                    self.assertIn("create:dresswell-web", res.stdout)
                    self.assertIn("bind:proj_created", res.stdout)
                    self.assertIn("deploy:proj_created:res_zip_123", res.stdout)
                elif scenario == "reuse_unbound_existing":
                    self.assertNotIn("create:dresswell-web", res.stdout)
                    self.assertIn("bind:proj_existing", res.stdout)
                    self.assertIn("deploy:proj_existing:res_zip_123", res.stdout)
                else:
                    self.assertNotIn("create:dresswell-web", res.stdout)
                    self.assertNotIn("bind:", res.stdout)
                    self.assertIn("deploy:proj_bound:res_zip_123", res.stdout)


if __name__ == "__main__":
    unittest.main()

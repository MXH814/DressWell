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

    def test_vefaas_ensure_function_defaults_to_native_node24(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            state="$(mktemp)"
            trap 'rm -f "$state"' EXIT
            ve() {
              case "$2" in
                ListFunctions)
                  if [[ ! -s "$state" ]]; then
                    echo '{"Result":{"Items":[]}}'
                  else
                    echo '{"Result":{"Items":[{"Id":"fn_node24","Name":"dresswell-api","Runtime":"native-node24/v1","CpuStrategy":"request"}]}}'
                  fi
                  ;;
                CreateFunction)
                  printf 'ARGS:%s\n' "$*" >&2
                  echo 1 >"$state"
                  echo '{"Result":{"Id":"fn_node24"}}'
                  ;;
                GetFunction)
                  echo '{"Result":{"Id":"fn_node24","Name":"dresswell-api","Runtime":"native-node24/v1","CpuStrategy":""}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_api_function --region cn-beijing
        """, str(cli))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "fn_node24")
        self.assertIn("--Runtime native-node24/v1", result.stderr)
        self.assertIn("--CpuStrategy request", result.stderr)

    def test_vefaas_ensure_function_rejects_legacy_runtime_or_cpu_strategy(self):
        cli = READINESS.with_name("cli.sh")
        for runtime, cpu_strategy, expected_err in (
            ("native/v1", "request", "Runtime='native/v1'"),
            ("native-node24/v1", "always", "CpuStrategy='always'"),
        ):
            with self.subTest(runtime=runtime, cpu_strategy=cpu_strategy):
                result = bash("""
                    set -eo pipefail
                    source "$1"
                    ve() {
                      case "$2" in
                        ListFunctions)
                          printf '{"Result":{"Items":[{"Id":"fn_old","Name":"dresswell-api","Runtime":"%s","CpuStrategy":"%s"}]}}\n' "$RT" "$CPU"
                          ;;
                        GetFunction)
                          printf '{"Result":{"Id":"fn_old","Name":"dresswell-api","Runtime":"%s","CpuStrategy":"%s"}}\n' "$RT" "$CPU"
                          ;;
                        *) return 2 ;;
                      esac
                    }
                    RT="$2" CPU="$3" aidap_ensure_api_function --region cn-beijing
                """, str(cli), runtime, cpu_strategy)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(expected_err, result.stderr)
                self.assertIn("DeleteFunction --Id fn_old", result.stderr)

    def test_vefaas_ensure_function_reuses_matching_existing_function(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$2" in
                ListFunctions)
                  echo '{"Result":{"Items":[{"Id":"fn_ok","Name":"dresswell-api","Runtime":"native-node24/v1","CpuStrategy":"request"}]}}'
                  ;;
                GetFunction)
                  echo '{"Result":{"Id":"fn_ok","Name":"dresswell-api","Runtime":"native-node24/v1","CpuStrategy":"request"}}'
                  ;;
                CreateFunction)
                  echo 'should not recreate' >&2
                  return 9
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_api_function --region cn-beijing
        """, str(cli))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "fn_ok")

    def test_vefaas_release_wait_handles_done_and_failed(self):
        cli = READINESS.with_name("cli.sh")
        ok_run = bash("""
            set -eo pipefail
            source "$1"
            VEFAAS_RELEASE_POLL_SECONDS=0
            state="$(mktemp)"
            trap 'rm -f "$state"' EXIT
            ve() {
              if [[ ! -s "$state" ]]; then
                echo 1 >"$state"
                echo '{"Result":{"Status":"inprogress"}}'
              else
                echo '{"Result":{"Status":"done"}}'
              fi
            }
            aidap_wait_api_release fn_1
        """, str(cli))
        self.assertEqual(ok_run.returncode, 0, ok_run.stderr)

        fail_run = bash("""
            set -eo pipefail
            source "$1"
            VEFAAS_RELEASE_POLL_SECONDS=0
            ve() {
              echo '{"Result":{"Status":"failed","StatusMessage":"crash on boot"}}'
            }
            aidap_wait_api_release fn_1
        """, str(cli))
        self.assertNotEqual(fail_run.returncode, 0)
        self.assertIn("crash on boot", fail_run.stderr)

    def test_apig_binding_reuses_running_gateway_and_extracts_public_domain(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig:CreateGatewayService)
                  echo '{"Result":{"Id":"svc_1"}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig:CreateUpstream)
                  echo '{"Result":{"Id":"up_1"}}'
                  ;;
                apig20221112:ListRoutes)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig20221112:CreateRoute)
                  echo '{"Result":{"Id":"rt_1"}}'
                  ;;
                apig:GetGatewayService)
                  echo '{"Result":{"GatewayService":{"Id":"svc_1","Domains":[{"Domain":"inner.ivolces.com"},{"Domain":"svc1.apig-cn-beijing.volces.com"}]}}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_1 dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "https://svc1.apig-cn-beijing.volces.com")

    def test_apig_binding_fails_when_balance_blocks_gateway_creation(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig:CreateGateway)
                  echo 'BalanceNotEnough: less than 100 yuan' >&2
                  return 1
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_1 dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("BalanceNotEnough", result.stderr)

    def test_apig_binding_reuses_valid_existing_upstream_and_route_without_mutation(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[{"Id":"svc_1","Name":"dresswell-api-service"}]}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[{"Id":"up_1","Name":"dresswell-api"}]}}'
                  ;;
                apig:GetUpstream)
                  echo '{"Result":{"Upstream":{"Id":"up_1","Name":"dresswell-api","SourceType":"VeFaas","UpstreamSpec":{"VeFaas":{"FunctionId":"fn_new"}}}}}'
                  ;;
                apig20221112:ListRoutes)
                  echo '{"Result":{"Items":[{"Id":"rt_1","Name":"dresswell-api-root"}]}}'
                  ;;
                apig20221112:GetRoute)
                  echo '{"Result":{"Route":{"Id":"rt_1","Name":"dresswell-api-root","Enable":true,"UpstreamList":[{"UpstreamId":"up_1","Weight":100}],"MatchRule":{"Path":{"MatchType":"Prefix","MatchContent":"/"},"Method":["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"]}}}}'
                  ;;
                apig:UpdateUpstream|apig20221112:UpdateRoute|apig:CreateUpstream|apig20221112:CreateRoute)
                  echo "unexpected write $1:$2" >&2
                  return 9
                  ;;
                apig:GetGatewayService)
                  echo '{"Result":{"GatewayService":{"Id":"svc_1","Domains":[{"Domain":"svc1.apig-cn-beijing.volces.com"}]}}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_new dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), "https://svc1.apig-cn-beijing.volces.com")

    def test_apig_binding_reconciles_stale_upstream_and_disabled_route_and_verifies_readback(self):
        cli = READINESS.with_name("cli.sh")
        reconciled = bash("""
            set -eo pipefail
            source "$1"
            up_state="$(mktemp)"
            rt_state="$(mktemp)"
            trap 'rm -f "$up_state" "$rt_state"' EXIT
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[{"Id":"svc_1","Name":"dresswell-api-service"}]}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[{"Id":"up_1","Name":"dresswell-api"}]}}'
                  ;;
                apig:GetUpstream)
                  if [[ ! -s "$up_state" ]]; then
                    echo '{"Result":{"Upstream":{"Id":"up_1","Name":"dresswell-api","SourceType":"VeFaas","UpstreamSpec":{"VeFaas":{"FunctionId":"fn_old"}}}}}'
                  else
                    echo '{"Result":{"Upstream":{"Id":"up_1","Name":"dresswell-api","SourceType":"VeFaas","UpstreamSpec":{"VeFaas":{"FunctionId":"fn_new"}}}}}'
                  fi
                  ;;
                apig:UpdateUpstream)
                  printf 'UPDATE_UP:%s\n' "$*" >&2
                  echo 1 >"$up_state"
                  echo '{"Result":{"Id":"up_1"}}'
                  ;;
                apig20221112:ListRoutes)
                  echo '{"Result":{"Items":[{"Id":"rt_1","Name":"dresswell-api-root"}]}}'
                  ;;
                apig20221112:GetRoute)
                  if [[ ! -s "$rt_state" ]]; then
                    echo '{"Result":{"Route":{"Id":"rt_1","Name":"dresswell-api-root","Enable":false,"UpstreamList":[{"UpstreamId":"up_other","Weight":100}],"MatchRule":{"Path":{"MatchType":"Prefix","MatchContent":"/old"},"Method":["GET"]}}}}'
                  else
                    echo '{"Result":{"Route":{"Id":"rt_1","Name":"dresswell-api-root","Enable":true,"UpstreamList":[{"UpstreamId":"up_1","Weight":100}],"MatchRule":{"Path":{"MatchType":"Prefix","MatchContent":"/"},"Method":["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"]}}}}'
                  fi
                  ;;
                apig20221112:UpdateRoute)
                  printf 'UPDATE_RT:%s\n' "$*" >&2
                  echo 1 >"$rt_state"
                  echo '{"Result":{"Id":"rt_1"}}'
                  ;;
                apig:GetGatewayService)
                  echo '{"Result":{"GatewayService":{"Id":"svc_1","Domains":[{"Domain":"svc1.apig-cn-beijing.volces.com"}]}}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_new dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertEqual(reconciled.returncode, 0, reconciled.stderr)
        self.assertEqual(reconciled.stdout.strip(), "https://svc1.apig-cn-beijing.volces.com")
        self.assertIn("UPDATE_UP:", reconciled.stderr)
        self.assertIn("fn_new", reconciled.stderr)
        self.assertIn("UPDATE_RT:", reconciled.stderr)

        still_stale = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[{"Id":"svc_1","Name":"dresswell-api-service"}]}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[{"Id":"up_1","Name":"dresswell-api"}]}}'
                  ;;
                apig:GetUpstream)
                  echo '{"Result":{"Upstream":{"Id":"up_1","Name":"dresswell-api","SourceType":"VeFaas","UpstreamSpec":{"VeFaas":{"FunctionId":"fn_old"}}}}}'
                  ;;
                apig:UpdateUpstream)
                  echo '{"Result":{"Id":"up_1"}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_new dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertNotEqual(still_stale.returncode, 0)
        self.assertIn("still does not target VeFaas function fn_new", still_stale.stderr)

        route_still_disabled = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[{"Id":"svc_1","Name":"dresswell-api-service"}]}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[{"Id":"up_1","Name":"dresswell-api"}]}}'
                  ;;
                apig:GetUpstream)
                  echo '{"Result":{"Upstream":{"Id":"up_1","Name":"dresswell-api","SourceType":"VeFaas","UpstreamSpec":{"VeFaas":{"FunctionId":"fn_new"}}}}}'
                  ;;
                apig20221112:ListRoutes)
                  echo '{"Result":{"Items":[{"Id":"rt_1","Name":"dresswell-api-root"}]}}'
                  ;;
                apig20221112:GetRoute)
                  echo '{"Result":{"Route":{"Id":"rt_1","Name":"dresswell-api-root","Enable":false,"UpstreamList":[{"UpstreamId":"up_other","Weight":100}],"MatchRule":{"Path":{"MatchType":"Prefix","MatchContent":"/"},"Method":["GET"]}}}}'
                  ;;
                apig20221112:UpdateRoute)
                  echo '{"Result":{"Id":"rt_1"}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_new dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertNotEqual(route_still_disabled.returncode, 0)
        self.assertIn("still does not match required binding", route_still_disabled.stderr)

    def test_apig_binding_fails_when_create_route_returns_empty_id(self):
        cli = READINESS.with_name("cli.sh")
        result = bash("""
            set -eo pipefail
            source "$1"
            ve() {
              case "$1:$2" in
                apig:ListGateways)
                  echo '{"Result":{"Items":[{"Id":"gw_1","Name":"dresswell-gw","Status":"Running"}]}}'
                  ;;
                apig:ListGatewayServices)
                  echo '{"Result":{"Items":[{"Id":"svc_1","Name":"dresswell-api-service"}]}}'
                  ;;
                apig:ListUpstreams)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig:CreateUpstream)
                  echo '{"Result":{"Id":"up_1"}}'
                  ;;
                apig20221112:ListRoutes)
                  echo '{"Result":{"Items":[]}}'
                  ;;
                apig20221112:CreateRoute)
                  echo '{"Result":{}}'
                  ;;
                apig:GetGatewayService)
                  echo '{"Result":{"GatewayService":{"Id":"svc_1","Domains":[{"Domain":"svc1.apig-cn-beijing.volces.com"}]}}}'
                  ;;
                *) return 2 ;;
              esac
            }
            aidap_ensure_apig_binding fn_new dresswell-gw cn-beijing vpc-1 sub-1 --region cn-beijing
        """, str(cli))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("Failed to obtain APIG Route ID", result.stderr)
        self.assertEqual(result.stdout.strip(), "")


if __name__ == "__main__":
    unittest.main()

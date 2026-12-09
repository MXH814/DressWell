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
def readiness_server(api_status):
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


if __name__ == "__main__":
    unittest.main()

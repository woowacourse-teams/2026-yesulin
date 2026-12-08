import argparse
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass
import http.client
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import queue
import secrets
import socket
import subprocess
import tempfile
import threading
import time
import uuid


HOST = "127.0.0.1"
SCHEMA = "yesulin_booking_handoff_lab"
FIXTURE_USER = "booking_fixture"
BUCKET = "yesulin-handoff-lab"


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def free_port():
    with socket.socket() as sock:
        sock.bind((HOST, 0))
        return sock.getsockname()[1]


def wait_ready(process, probe, label):
    end = time.monotonic() + 90
    while time.monotonic() < end:
        require(process.poll() is None, f"{label} exited before it was ready")
        try:
            if probe():
                return
        except (OSError, http.client.HTTPException, subprocess.CalledProcessError, subprocess.TimeoutExpired):
            pass
        time.sleep(0.25)
    raise TimeoutError(f"{label} did not become ready")


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=30)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=5)


def spawn(stack, command, cwd, log, env=None):
    with log.open("wb") as sink:
        process = subprocess.Popen(command, cwd=cwd, stdout=sink, stderr=subprocess.STDOUT, env=env)
    stack.callback(stop, process)
    return process


@dataclass(frozen=True)
class MySqlLab:
    mysql: Path
    port: int
    password: str

    def query(self, sql):
        args = [str(self.mysql), "--no-defaults", "--no-login-paths", "--protocol=TCP", f"--host={HOST}",
                f"--port={self.port}", f"--user={FIXTURE_USER}", "--connect-timeout=2", "--batch",
                "--skip-column-names", SCHEMA]
        result = subprocess.run(args, input=sql, env={"MYSQL_PWD": self.password}, text=True,
                                capture_output=True, check=True, timeout=10)
        return result.stdout.strip()


def start_mysql(stack, mysql_bin, scratch, port):
    mysqld = str(mysql_bin / "mysqld")
    datadir = scratch / "mysql-data"
    lab = MySqlLab(mysql_bin / "mysql", port, secrets.token_hex(20))
    initialize_mysql(mysqld, datadir, scratch)
    command = mysql_command(mysqld, datadir, scratch)
    bootstrap_mysql(stack, command, scratch, lab)
    process = spawn(stack, [*command, f"--port={port}"], scratch, scratch / "mysql.log")
    wait_ready(process, lambda: lab.query("SELECT DATABASE();") == SCHEMA, "MySQL lab")
    return lab


def bootstrap_mysql(stack, command, scratch, lab):
    process = spawn(stack, [*command, "--skip-networking"], scratch, scratch / "mysql-bootstrap.log")
    socket_path = scratch / "mysql.sock"
    wait_ready(process, lambda: socket_query(lab.mysql, socket_path, "SELECT @@skip_networking;") == "1",
               "socket-only MySQL bootstrap")
    socket_query(lab.mysql, socket_path, bootstrap_sql(lab.password))
    stop(process)


def socket_query(mysql, socket_path, sql):
    args = [str(mysql), "--no-defaults", "--no-login-paths", "--protocol=SOCKET", f"--socket={socket_path}",
            "--user=root", "--connect-timeout=2", "--batch", "--skip-column-names"]
    result = subprocess.run(args, input=sql, env={}, text=True, capture_output=True, check=True, timeout=10)
    return result.stdout.strip()


def bootstrap_sql(password):
    admin = secrets.token_hex(20)
    return f"""ALTER USER 'root'@'localhost' IDENTIFIED BY '{admin}';
CREATE DATABASE {SCHEMA};
CREATE USER '{FIXTURE_USER}'@'{HOST}' IDENTIFIED BY '{password}';
GRANT ALL ON {SCHEMA}.* TO '{FIXTURE_USER}'@'{HOST}';
"""


def initialize_mysql(mysqld, datadir, scratch):
    datadir.mkdir()
    with (scratch / "mysql-init.log").open("wb") as sink:
        subprocess.run([mysqld, "--no-defaults", "--initialize-insecure", f"--datadir={datadir}"],
                       cwd=scratch, stdout=sink, stderr=subprocess.STDOUT, timeout=90, check=True)


def mysql_command(mysqld, datadir, scratch):
    return [mysqld, "--no-defaults", f"--bind-address={HOST}", f"--datadir={datadir}",
            f"--socket={scratch / 'mysql.sock'}", f"--pid-file={scratch / 'mysql.pid'}", "--skip-name-resolve",
            "--mysqlx=OFF", "--general-log=OFF", "--slow-query-log=OFF", "--skip-log-bin"]


class QuietHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass


class BucketSetupStub(QuietHandler):
    def do_HEAD(self):
        if self.path != f"/{BUCKET}":
            return self.send_error(404)
        self.send_response(200)
        self.end_headers()

    def do_PUT(self):
        if self.path not in (f"/{BUCKET}?cors", f"/{BUCKET}?policy"):
            return self.send_error(404)
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        self.send_response(204)
        self.end_headers()


@contextmanager
def local_http(handler):
    with ThreadingHTTPServer((HOST, 0), handler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            yield server.server_port
        finally:
            server.shutdown()
            thread.join(timeout=5)


def request(port, method, path, body=None, headers=None):
    conn = http.client.HTTPConnection(HOST, port, timeout=10)
    try:
        conn.request(method, path, body=body, headers=headers or {})
        reply = conn.getresponse()
        return reply.status, reply.getheaders(), reply.read()
    finally:
        conn.close()


def start_app(stack, args, scratch, label, port, lab, bucket_port):
    app_dir = scratch / label
    app_dir.mkdir()
    cmd = [args.java, "-Xmx512m", "-jar", str(args.jar), "--spring.profiles.active=local",
           f"--server.address={HOST}", f"--server.port={port}", "--spring.flyway.locations=classpath:db/migration",
           "--yesulin.storage.localstack.testcontainers-enabled=false", f"--yesulin.storage.s3.bucket={BUCKET}",
           f"--yesulin.storage.localstack.endpoint=http://{HOST}:{bucket_port}", "--yesulin.notice.scheduler-enabled=false",
           "--yesulin.monitoring.enabled=false", "--yesulin.sms.enabled=false",
           f"--spring.mail.host={HOST}", "--spring.mail.port=1", "--yesulin.mail.from=handoff@example.invalid"]
    process = spawn(stack, cmd, app_dir, scratch / f"{label}.log", app_env(lab))
    wait_ready(process, lambda: is_ready(port), label)
    return process


def app_env(lab):
    jdbc = f"jdbc:mysql://{HOST}:{lab.port}/{SCHEMA}?allowPublicKeyRetrieval=true&sslMode=DISABLED&connectionTimeZone=UTC"
    return {"SPRING_DATASOURCE_URL": jdbc, "DB_USERNAME": FIXTURE_USER, "DB_PASSWORD": lab.password,
            "YESULIN_NOTICE_LINK_BASE_URL": f"http://{HOST}:3000", "TZ": "UTC",
            "AWS_EC2_METADATA_DISABLED": "true", "LANG": "en_US.UTF-8"}


def is_ready(port):
    status, _, body = request(port, "GET", "/actuator/health/readiness")
    return status == 200 and json.loads(body)["status"] == "UP"


def seed(lab, show_id):
    lab.query(f"""
        INSERT INTO file_assets (id, object_key, owner_id, original_filename, content_type, file_type, size, status)
        VALUES (1, 'public/fixture', 1, 'fixture.png', 'image/png', 'IMAGE', 1, 'READY');
        INSERT INTO shows (id, public_id, owner_id, title, genre, description, venue_name, road_address,
                           detail_address, zonecode, running_minutes, age_rating, inquiry_phone, poster_file_id,
                           status, host_name)
        VALUES (1, '{show_id}', 1, 'Local handoff fixture', 'PLAY', '', 'Local venue', 'Local address',
                '', '', 90, '', '02-000-0000', 1, 'OPEN', 'Local fixture');
        INSERT INTO show_sessions (id, show_id, starts_at, capacity)
        VALUES (1, 1, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 2 DAY), 3);
    """)


def booking_headers(port):
    status, headers, _ = request(port, "GET", "/api/v1/sessions/current")
    require(status in (200, 401), f"Unexpected session status {status}")
    cookies = SimpleCookie()
    for key, value in headers:
        if key.lower() == "set-cookie":
            cookies.load(value)
    token = cookies["XSRF-TOKEN"].value
    return {"Content-Type": "application/json", "Cookie": f"XSRF-TOKEN={token}", "X-CSRF-Token": token}


def lost_reply(port, path, headers, body):
    observed = queue.Queue(maxsize=1)

    class DropReply(QuietHandler):
        def do_POST(self):
            submitted = self.rfile.read(int(self.headers["Content-Length"]))
            observed.put(request(port, "POST", path, submitted, headers))

    with local_http(DropReply) as gate:
        try:
            request(gate, "POST", path, body, headers)
        except http.client.RemoteDisconnected:
            return observed.get(timeout=2)
        raise RuntimeError("The client unexpectedly received a response from the fault gate")


def remaining(port, show_path):
    status, _, body = request(port, "GET", show_path)
    require(status == 200, f"Public show GET on port {port}: HTTP {status} {body[:200]!r}")
    sessions = json.loads(body)["sessions"]
    return next(item["remainingSeats"] for item in sessions if item["id"] == 1)


def reservation_rows(lab):
    return lab.query("""
        SELECT COUNT(*), COALESCE(SUM(CASE WHEN status='CONFIRMED' THEN ticket_count END),0),
               COALESCE(MAX(code), '-'), COALESCE(MAX(request_key), '-'), COALESCE(MIN(id), 0)
        FROM reservations WHERE session_id=1;
        """)


def boot_pair(stack, args, scratch, lab, stub_port):
    config = scratch / "config" / "server"
    config.mkdir(parents=True)
    (config / "local.env").write_text("\n", encoding="utf-8")
    a_port, b_port = free_port(), free_port()
    require(a_port != b_port, "Could not allocate two different app ports")
    app_a = start_app(stack, args, scratch, "server-a", a_port, lab, stub_port)
    app_b = start_app(stack, args, scratch, "server-b", b_port, lab, stub_port)
    return app_a, app_b, a_port, b_port


def check_first_write(lab, a_port, show_path, post_path, request_id, body):
    require(remaining(a_port, show_path) == 3, "Expected three available seats before booking")
    require(reservation_rows(lab) == "0\t0\t-\t-\t0", "The fixture is not empty")
    status, _, receipt = lost_reply(a_port, post_path, booking_headers(a_port), body)
    require(status == 201, f"The fault gate received HTTP {status} instead of 201")
    code = json.loads(receipt)["code"]
    saved = reservation_rows(lab)
    fields, row_id = saved.rsplit("\t", 1)
    require(fields == f"1\t1\t{code}\t{request_id}" and int(row_id) > 0, "A did not commit one matching seat")
    require(remaining(a_port, show_path) == 2, "A did not show two remaining seats")
    return receipt, saved


def check_replay(lab, b_port, show_path, post_path, body, receipt, saved):
    require(reservation_rows(lab) == saved, "B did not see A's committed reservation row")
    require(remaining(b_port, show_path) == 2, "B did not see the committed seat before replay")
    status, _, replay = request(b_port, "POST", post_path, body, booking_headers(b_port))
    require(status == 201 and replay == receipt, f"B did not return the original receipt (HTTP {status})")
    require(remaining(b_port, show_path) == 2, "B changed the remaining seats")
    require(reservation_rows(lab) == saved, "B did not preserve the same reservation row and ticket count")


def run_case(lab, pair):
    app_a, app_b, a_port, b_port = pair
    show_id, request_id = uuid.uuid4(), uuid.uuid4()
    seed(lab, show_id)
    show_path = f"/api/v1/public/shows/{show_id}"
    post_path = f"{show_path}/sessions/1/reservations"
    body = json.dumps({"requestId": str(request_id), "bookerName": "Handoff fixture", "bookerPhone": "010-0000-0000",
                       "ticketCount": 1, "privacyAgreed": True}).encode("utf-8")
    receipt, saved = check_first_write(lab, a_port, show_path, post_path, request_id, body)
    stop(app_a)
    require(app_a.poll() is not None and app_b.poll() is None, "Expected A stopped and B still running")
    check_replay(lab, b_port, show_path, post_path, body, receipt, saved)
    return lab_evidence(lab, pair, saved)


def lab_evidence(lab, pair, saved):
    app_a, app_b, a_port, b_port = pair
    rows, confirmed, code, request_id, row_id = saved.split("\t")
    return {"mysql": lab.query("SELECT VERSION();"), "schema": SCHEMA, "mysql_port": lab.port,
            "flyway_applied": int(lab.query("SELECT COUNT(*) FROM flyway_schema_history WHERE success=1;")),
            "server_a": {"pid": app_a.pid, "port": a_port, "stopped_before_b_retry": True},
            "server_b": {"pid": app_b.pid, "port": b_port}, "request_id": str(request_id),
            "first_upstream_status": 201, "first_client_response": "disconnected_before_headers",
            "b_status": 201, "same_receipt": True, "reservation_code": code, "database_row_id": int(row_id),
            "remaining_seats": [3, 2, 2], "reservation_rows": int(rows), "confirmed_tickets": int(confirmed)}


def report_logs(scratch):
    for path in sorted(scratch.glob("*.log")):
        lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
        print(f"{path.name} (last 40 lines)\n" + "\n".join(lines[-40:]))


def experiment(args):
    with tempfile.TemporaryDirectory(prefix="yesulin-booking-handoff-") as run_dir:
        scratch = Path(run_dir)
        try:
            with ExitStack() as stack:
                lab = start_mysql(stack, args.mysql_bin, scratch, free_port())
                stub = stack.enter_context(local_http(BucketSetupStub))
                evidence = run_case(lab, boot_pair(stack, args, scratch, lab, stub))
        except (Exception, KeyboardInterrupt):
            report_logs(scratch)
            raise
    require(not scratch.exists(), "Temporary fixture directory was not removed")
    print(json.dumps({**evidence, "temporary_data_removed": True}, indent=2))


def main():
    parser = argparse.ArgumentParser(description="Verify an idempotent reservation retry across two local JVMs")
    parser.add_argument("--jar", type=Path, required=True)
    parser.add_argument("--mysql-bin", type=Path, required=True)
    parser.add_argument("--java", default="java")
    args = parser.parse_args()
    args.jar, args.mysql_bin = args.jar.resolve(strict=True), args.mysql_bin.resolve(strict=True)
    experiment(args)


if __name__ == "__main__":
    main()
